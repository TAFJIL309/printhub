/**
 * Deterministic Code-39 / Barcode-style crisp SVG renderer (zero runtime network calls).
 * Encodes alphanumeric SKU / barcode text into scannable-style Code 39 bars with human-readable label.
 */
const CODE39_MAP: Record<string, string> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw', 'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn',
  'F': 'nnwnwwnnn', 'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
  'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww', 'O': 'wnnnwnnwn',
  'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn', 'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn',
  'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw', 'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn',
  'Z': 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
  '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '$': 'nwnwnwnnn',
};

export function encodeCode39Bars(rawValue: string): Array<{ x: number; w: number }> {
  const clean = `*${String(rawValue || 'PH001').toUpperCase().replace(/[^0-9A-Z\-. /+%$]/g, '-')}*`;
  const narrow = 2;
  const wide = 5;
  const bars: Array<{ x: number; w: number }> = [];
  let cursor = 8;

  for (const ch of clean) {
    const pattern = CODE39_MAP[ch] ?? CODE39_MAP['-'];
    for (let i = 0; i < pattern.length; i++) {
      const width = pattern[i] === 'w' ? wide : narrow;
      if (i % 2 === 0) {
        bars.push({ x: cursor, w: width });
      }
      cursor += width;
    }
    cursor += narrow; // inter-character gap
  }
  return bars;
}

export function getCode39Width(rawValue: string): number {
  const bars = encodeCode39Bars(rawValue);
  if (bars.length === 0) return 180;
  const last = bars[bars.length - 1];
  return last.x + last.w + 8;
}
