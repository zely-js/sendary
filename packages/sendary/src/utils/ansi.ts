const wrap = (open: number, close: number) => (text: string) =>
  process.env.NO_COLOR ? text : `\x1b[${open}m${text}\x1b[${close}m`;

export const ansi = {
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  blue: wrap(34, 39),
  cyan: wrap(36, 39),
  white: wrap(37, 39),
  gray: wrap(90, 39),
  bold: wrap(1, 22),
  bgGreen: wrap(42, 49),
};
