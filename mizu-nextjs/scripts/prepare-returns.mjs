import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";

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

export async function prepareReturns(directory, name) {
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
