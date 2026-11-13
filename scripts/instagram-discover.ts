import { safeFetch } from "../packages/instagram/src/network";
for (const account of ["instagram", "nasa", "zuck"]) {
  try {
    const page = await safeFetch(`https://www.instagram.com/${account}/`);
    const html = page.bytes.toString("utf8");
    const codes = [
      ...new Set(
        [
          ...html.matchAll(
            /"(?:shortcode|code)"\s*:\s*"([A-Za-z0-9_-]{8,30})"/g,
          ),
        ].map((m) => m[1]),
      ),
    ].slice(0, 5);
    console.log(
      account,
      codes.map((code) => `https://www.instagram.com/p/${code}/`),
    );
  } catch {
    console.log(account, "unavailable");
  }
}
