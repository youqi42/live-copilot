declare module '*?raw' {
  const text: string;
  export default text;
}
/** 'local' | 'commercial', set by scripts/build.mjs --flavor. */
declare const __FLAVOR__: 'local' | 'commercial';
