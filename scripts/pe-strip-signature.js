// Removes the (now invalid) Authenticode signature from a Windows executable.
// Modifying node.exe invalidates the OpenJS signature it ships with; a broken signature is worse than none.
const fs = require('fs');

function stripSignature(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt16LE(0) !== 0x5a4d) throw new Error('not an executable');
  const pe = buf.readUInt32LE(0x3c);
  if (buf.readUInt32LE(pe) !== 0x4550) throw new Error('not a PE file');
  const opt = pe + 24;
  const magic = buf.readUInt16LE(opt);
  const dirs = opt + (magic === 0x20b ? 112 : 96);   // data directories (PE32+ / PE32)
  const entry = dirs + 4 * 8;                         // index 4 = certificate table
  const offset = buf.readUInt32LE(entry);             // a file offset, not an address
  const size = buf.readUInt32LE(entry + 4);
  if (!offset || !size) return false;                 // already unsigned
  buf.writeUInt32LE(0, entry);
  buf.writeUInt32LE(0, entry + 4);
  fs.writeFileSync(file, offset + size >= buf.length ? buf.subarray(0, offset) : buf); // the table sits at the end
  return true;
}
module.exports = { stripSignature };
