const publication = /^[a-z0-9][a-z0-9-]*\.substack\.com$/i;
// Verified against a public Substack preload on 2026-11-12. Add hosts only after
// checking the hosted page's pub.custom_domain and pub.subdomain together.
export const customPublications: Record<string, string> = {
  "www.thebulwark.com": "thebulwark",
};
const slug = /^[a-z0-9][a-z0-9-]*$/i;
const notePath = /^\/@([a-z0-9_-]+)\/note\/c-([1-9][0-9]*)\/?$/i;

export function identifySubstackUrl(value: string): { canonicalUrl: string } {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    !(
      publication.test(url.hostname) ||
      url.hostname === "substack.com" ||
      customPublications[url.hostname]
    )
  )
    throw new Error("Unsupported Substack publication URL.");
  const match = /^\/p\/([^/]+)\/?$/.exec(url.pathname);
  const note = notePath.exec(url.pathname);
  if (url.hostname === "substack.com" && note)
    return {
      canonicalUrl: `https://substack.com/@${note[1].toLowerCase()}/note/c-${note[2]}`,
    };
  if (
    !(publication.test(url.hostname) || customPublications[url.hostname]) ||
    !match ||
    !slug.test(match[1])
  )
    throw new Error("Unsupported Substack article path.");
  return {
    canonicalUrl: `https://${url.hostname.toLowerCase()}/p/${match[1]}`,
  };
}
