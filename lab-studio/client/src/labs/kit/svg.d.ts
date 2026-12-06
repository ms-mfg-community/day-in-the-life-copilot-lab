// The client's tsconfig has no vite/client types, so the one asset kind the kit imports is declared here:
// Vite hands back the URL the image is served from.
declare module "*.svg" {
  const src: string;
  export default src;
}
