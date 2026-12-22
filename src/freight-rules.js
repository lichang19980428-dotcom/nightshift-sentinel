// freight-rules.js
// Special-container (OT/FR) freight rules used by our forwarding desk,
// encoded as a small testable library:
//   - container inner dimensions and height limits
//   - OW (over-width) / OH (over-height) judgement
//   - box suggestion: over-height -> OT, over-width -> FR, both -> FR
//
// Business rules (desk canon):
//   - Width over the ISO outer width 2.438 m is OW.
//   - Height is OH when it exceeds the inner height of the chosen box
//     (FR 1.95 / 2.26, OT 2.30 / 2.65 for the high-cube open top).
//   - A 75 cm over-height piece must be quoted on the 40OT HC (2.65 m),
//     never on a standard 40OT.

export const ISO_OUTER_WIDTH_M = 2.438;

// Inner dimensions in metres. innerHeightM is the cargo height limit.
export const CONTAINERS = Object.freeze({
  '20GP':    { innerLengthM: 5.898,  innerWidthM: 2.352, innerHeightM: 2.393, kind: 'dry' },
  '40GP':    { innerLengthM: 12.032, innerWidthM: 2.352, innerHeightM: 2.393, kind: 'dry' },
  '40HQ':    { innerLengthM: 12.032, innerWidthM: 2.352, innerHeightM: 2.698, kind: 'dry' },
  '20OT':    { innerLengthM: 5.898,  innerWidthM: 2.352, innerHeightM: 2.30,  kind: 'open-top' },
  '40OT':    { innerLengthM: 12.032, innerWidthM: 2.352, innerHeightM: 2.30,  kind: 'open-top' },
  '40OT HC': { innerLengthM: 12.032, innerWidthM: 2.352, innerHeightM: 2.65,  kind: 'open-top' },
  '20FR':    { innerLengthM: 5.95,   innerWidthM: 2.216, innerHeightM: 1.95,  kind: 'flat-rack' },
  '40FR':    { innerLengthM: 12.06,  innerWidthM: 2.216, innerHeightM: 1.95,  kind: 'flat-rack' },
  '40FR HC': { innerLengthM: 12.06,  innerWidthM: 2.216, innerHeightM: 2.26,  kind: 'flat-rack' },
});

// Rough payload hints in tonnes. Advisory only: real limits depend on the
// carrier and the unit, so the desk never quotes from this table alone.
export const PAYLOAD_HINT_T = Object.freeze({
  '20GP': 28, '40GP': 26, '40HQ': 26,
  '20OT': 28, '40OT': 26, '40OT HC': 26,
  '20FR': 31, '40FR': 40, '40FR HC': 40,
});

// Parse an inquiry dimension string such as "9.112*2.5*3.779",
// "11500x3300x3200" (millimetres) or "8.2/2.10/3.4".
// Returns { lengthM, widthM, heightM } or null when unparseable.
// Values above 30 are read as millimetres.
export function parseDims(text) {
  if (typeof text !== 'string') return null;
  const parts = text.trim().split(/[*xX×/]/).map((p) => Number.parseFloat(p));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n <= 0)) return null;
  const toM = (n) => (n > 30 ? n / 1000 : n);
  const [lengthM, widthM, heightM] = parts.map(toM);
  return { lengthM, widthM, heightM };
}

export function isOverWidth(widthM) {
  return widthM > ISO_OUTER_WIDTH_M;
}

export function isOverHeight(heightM, containerType) {
  const box = CONTAINERS[containerType];
  if (!box) throw new Error(`unknown container type: ${containerType}`);
  return heightM > box.innerHeightM;
}

// Pick the smallest sensible box family for a piece of cargo.
// Returns { containerType, ow, oh, reasons } — reasons are human-readable
// notes the desk can paste into a worksheet.
export function suggestBox(cargo) {
  const { lengthM, widthM, heightM } = cargo;
  const ow = isOverWidth(widthM);
  const reasons = [];
  if (ow) reasons.push(`width ${widthM} m exceeds ${ISO_OUTER_WIDTH_M} m -> OW`);

  const fitsLength = (type) => lengthM <= CONTAINERS[type].innerLengthM;
  const long = lengthM > CONTAINERS['20GP'].innerLengthM;

  let containerType;
  if (ow) {
    // Over-width always goes on a flat rack; double over-size too.
    containerType = long ? '40FR' : '20FR';
    if (heightM > CONTAINERS[containerType].innerHeightM) {
      reasons.push(`height ${heightM} m exceeds ${containerType} inner height -> OH, FR carries it`);
    }
  } else if (heightM > CONTAINERS['40HQ'].innerHeightM || heightM > CONTAINERS['40OT'].innerHeightM) {
    // Over-height but within width: open top. Tall pieces need the HC.
    containerType = heightM > CONTAINERS['40OT'].innerHeightM ? '40OT HC' : '40OT';
    if (!long && heightM <= CONTAINERS['20OT'].innerHeightM) containerType = '20OT';
    reasons.push(`height ${heightM} m needs an open top -> ${containerType}`);
  } else {
    containerType = long ? '40HQ' : '20GP';
    if (!fitsLength(containerType)) containerType = '40HQ';
    reasons.push('within standard limits -> dry box');
  }

  // OH is flagged whenever the cargo is taller than the inner height of
  // the box it will ride on — flat racks included (desk canon).
  const oh = heightM > CONTAINERS[containerType].innerHeightM;
  if (oh && !reasons.some((r) => r.includes('OH'))) {
    reasons.push(`height ${heightM} m exceeds ${containerType} inner height ${CONTAINERS[containerType].innerHeightM} m -> OH`);
  }
  return { containerType, ow, oh, reasons };
}

// Full check used by the desk worksheet: dims + weight + a chosen box.
// "Problems" are wrong-box choices, not cargo characteristics: on a flat
// rack OW/OH is the whole point of the box, while a dry box physically
// cannot take either, and an over-height piece on a standard open top
// must step up to the 40OT HC (desk canon).
export function checkCargo(cargo, containerType) {
  const box = CONTAINERS[containerType];
  if (!box) throw new Error(`unknown container type: ${containerType}`);
  const problems = [];
  if (cargo.lengthM > box.innerLengthM) problems.push('too long for box');
  if (box.kind === 'dry') {
    if (isOverWidth(cargo.widthM)) problems.push('OW — a dry box cannot take over-width cargo');
    if (cargo.heightM > box.innerHeightM) problems.push('OH for this box');
  }
  if (box.kind === 'open-top' && cargo.heightM > box.innerHeightM && containerType !== '40OT HC') {
    problems.push('OH for this box — step up to 40OT HC');
  }
  const hint = PAYLOAD_HINT_T[containerType];
  if (cargo.weightT && hint && cargo.weightT > hint) {
    problems.push(`weight ${cargo.weightT} t above advisory payload ${hint} t — confirm with carrier`);
  }
  return { ok: problems.length === 0, problems };
}
