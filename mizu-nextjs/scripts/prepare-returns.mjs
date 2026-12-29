import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// The two silent Blender exports are fast-start MP4s with one AVC track.
// Copy whole groups of pictures. Only the MP4 index and durations change.
// Reject other layouts rather than publishing a clip with the wrong timing.
function boxes(bytes) {
  const result = {};
  for (let at = 0; at < bytes.length;) {
    const size = bytes.readUInt32BE(at);
    const type = bytes.toString("ascii", at + 4, at + 8);
    assert(size >= 8 && at + size <= bytes.length && !(type in result), "Unexpected MP4 box " + type);
    result[type] = bytes.subarray(at + 8, at + size);
    at += size;
  }
  return result;
}

function words(...values) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => buffer.writeUInt32BE(value, 4 * i));
  return buffer;
}

function box(type, ...data) {
  const size = data.reduce((n, b) => n + b.length, 8);
  return Buffer.concat([words(size), Buffer.from(type), ...data]);
}

function duration(data, offset, ticks) {
  assert.equal(data[0], 0, "Expected a version 0 duration");
  const copy = Buffer.from(data);
  copy.writeUInt32BE(ticks, offset);
  return copy;
}

// A fragmented copy lets the browser append an approach group and its
// matching return group at their original times, in either download order.
// Keep the edit list (B-frame delay), sample description and H.264 bytes.
function fragmentHeader({ftyp, mvhd, tkhd, edts, mdhd, hdlr, vmhd, dinf, stsd, step}) {
  const table = box("stbl", box("stsd", stsd), box("stts", words(0, 0)),
    box("stsc", words(0, 0)), box("stsz", words(0, 0, 0)), box("stco", words(0, 0)));
  const media = box("mdia", box("mdhd", mdhd), box("hdlr", hdlr),
    box("minf", box("vmhd", vmhd), box("dinf", dinf), table));
  const track = box("trak", box("tkhd", tkhd), box("edts", edts), media);
  const defaults = box("mvex", box("trex", words(0, tkhd.readUInt32BE(12), 1, step, 0, 0)));
  return Buffer.concat([box("ftyp", ftyp, Buffer.from("iso6")), box("moov", box("mvhd", mvhd), track, defaults)]);
}

function fragment({first, end, sequence, step, track, offsets, delays, mdat}) {
  const data = mdat.subarray(offsets[first], offsets[end]);
  // tfhd default-base-is-moof. All samples after the first depend on the IDR.
  const header = box("tfhd", words(0x020020, track, 0x01010000));
  const time = box("tfdt", words(0, first * step));
  const entries = [];
  for (let i = first; i < end; i++) entries.push(offsets[i+1] - offsets[i], delays[i]);
  const moof = offset => box("moof", box("mfhd", words(0, sequence)),
    box("traf", header, time, box("trun", words(0x000a05, end-first, offset, 0x02000000, ...entries))));
  return Buffer.concat([moof(moof(0).length + 8), box("mdat", data)]);
}

export async function prepareReturns(directory, name, {segmentsOnly = false} = {}) {
  const { ftyp, moov, mdat } = boxes(await readFile(join(directory, name + ".mp4")));
  const { mvhd, trak } = boxes(moov);
  const { tkhd, edts, mdia } = boxes(trak);
  const { elst } = boxes(edts);
  const { mdhd, hdlr, minf } = boxes(mdia);
  const { vmhd, dinf, stbl } = boxes(minf);
  const { stsd, stts, stss, stsz, ctts } = boxes(stbl);
  const samples = stsz.readUInt32BE(8);
  const step = stts.readUInt32BE(12);
  assert.equal(samples, 354);
  assert.equal(stsz.readUInt32BE(4), 0);
  assert.equal(stts.readUInt32BE(4), 1);
  assert.equal(mdhd.readUInt32BE(12), step * 24);
  assert.equal(elst.readUInt32BE(4), 1);
  assert.equal(ctts[0], 0);
  const sync = Array.from({ length: stss.readUInt32BE(4) }, (_, i) => stss.readUInt32BE(8 + 4*i) - 1);
  const offsets = [0], delays = [];
  for (let i = 0; i < samples; i++) offsets.push(offsets[i] + stsz.readUInt32BE(12 + 4*i));
  assert.equal(offsets[samples], mdat.length);
  for (let i = 8; i < ctts.length; i += 8) {
    const count = ctts.readUInt32BE(i);
    assert(count <= samples);
    for (let j = 0; j < count; j++) delays.push(ctts.readUInt32BE(i + 4));
  }
  assert.equal(delays.length, samples);
  assert(sync.includes(180), "Missing first return keyframe");
  assert.equal(sync[0], 0);
  const config = stsd.indexOf("avcC");
  assert(config > 0 && stsd.includes("avc1"));
  const codec = "avc1." + stsd.toString("hex", config + 5, config + 8);
  const init = fragmentHeader({ftyp, mvhd, tkhd, edts, mdhd, hdlr, vmhd, dinf, stsd, step});
  const version = createHash("sha256").update(init).update(moov).update(mdat).digest("hex").slice(0, 12);
  const prefix = join(directory, name + "-" + version);
  await writeFile(prefix + "-init.mp4", init);
  const sizes = [];
  for (const [i, first] of sync.entries()) {
    const end = sync[i+1] ?? samples;
    assert.equal(delays[first], elst.readUInt32BE(12));
    const bytes = fragment({first, end, sequence:i+1, step, track:tkhd.readUInt32BE(12), offsets, delays, mdat});
    sizes.push(bytes.length);
    await writeFile(prefix + "-" + first + ".m4s", bytes);
  }
  await writeFile(join(directory, name + "-segments.json"), JSON.stringify({version, codec, starts:sync, sizes}));
  if (segmentsOnly) return;

  // Preserve the native playback fallback, including browsers without MSE.
  for (const first of sync.filter(i => i >= 180)) {
    const count = samples - first;
    const ticks = Math.ceil(count * mvhd.readUInt32BE(12) / 24);
    const keys = sync.filter(i => i >= first).map(i => i - first + 1);
    const data = mdat.subarray(offsets[first]);
    assert.equal(data[4] & 31, 5, "Return must start on an IDR frame");
    assert.equal(delays[first], elst.readUInt32BE(12));
    // One contiguous chunk. Compute its byte offset after sizing the header.
    const chunk = words(0, 1, 0);
    const table = box("stbl", box("stsd", stsd), box("stts", words(0, 1, count, step)),
      box("stss", words(0, keys.length, ...keys)),
      box("ctts", words(0, count, ...delays.slice(first).flatMap(delay => [1, delay]))),
      box("stsc", words(0, 1, 1, count, 1)),
      box("stsz", words(0, 0, count), stsz.subarray(12 + first * 4)), box("stco", chunk));
    const media = box("mdia", box("mdhd", duration(mdhd, 16, count * step)), box("hdlr", hdlr),
      box("minf", box("vmhd", vmhd), box("dinf", dinf), table));
    const track = box("trak", box("tkhd", duration(tkhd, 20, ticks)),
      box("edts", box("elst", duration(elst, 8, ticks))), media);
    const header = Buffer.concat([box("ftyp", ftyp), box("moov", box("mvhd", duration(mvhd, 16, ticks)), track)]);
    // stco is the last box in the new header.
    header.writeUInt32BE(header.length + 8, header.length - 4);
    await writeFile(join(directory, name + "-from-" + first + ".mp4"), Buffer.concat([header, box("mdat", data)]));
  }
  return sync.filter(i => i >= 180);
}
