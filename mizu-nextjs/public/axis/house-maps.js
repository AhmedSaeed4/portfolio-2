// Keep decoding and RGBA conversion off the animation thread. All four
// atlases are opaque. WebGL expects their bottom scanline first.
let tryRGB = typeof ImageDecoder !== "undefined";
async function pixels(blob) {
  if (tryRGB && await ImageDecoder.isTypeSupported(blob.type)) {
    const decoder = new ImageDecoder({data: await blob.arrayBuffer(), type: blob.type, colorSpaceConversion: "none"});
    try {
      const {image} = await decoder.decode();
      try {
        // Firefox can decode straight to RGB. For planar YUV the browser's
        // WebP bitmap decoder preserves the original color conversion.
        if (["BGRX","RGBX","BGRA","RGBA"].includes(image.format)) {
          const {displayWidth: width, displayHeight: height} = image;
          const stride = width * 4;
          const data = new Uint8Array(stride * height);
          await image.copyTo(data, {format:"RGBA", layout:[{offset:0,stride}]});
          const row = new Uint8Array(stride);
          for (let a=0, b=data.length-stride; a<b; a+=stride, b-=stride) {
            row.set(data.subarray(a,a+stride));
            data.copyWithin(a,b,b+stride);
            data.set(row,b);
          }
          return {width,height,data};
        }
        tryRGB = false;
      } finally { image.close(); }
    } finally { decoder.close(); }
  }
  const bitmap = await createImageBitmap(blob, {
    imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
  });
  try {
    const {width,height} = bitmap;
    const ctx = new OffscreenCanvas(width,height).getContext("2d",{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    const data = new Uint8Array(ctx.getImageData(0,0,width,height).data.buffer);
    return {width,height,data};
  } finally { bitmap.close(); }
}

async function decode({index, blob}) {
  try {
    const decoded = await pixels(blob);
    self.postMessage({index, decoded}, [decoded.data.buffer]);
  } catch {
    self.postMessage({index});
  }
}

// A single visit requests four sheets. Limit peak decoder memory to one.
let queue = Promise.resolve();
self.onmessage = ({data}) => { queue = queue.then(() => decode(data)); };
