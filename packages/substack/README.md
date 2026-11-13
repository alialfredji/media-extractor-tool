# Substack provider

Public, anonymous, single-object extraction. No cookies or paid speech are enabled
by this package. Runtime code does not import the historical Save for Later adapter.

`identifySubstackUrl` and `canHandleSubstackUrl` are network-free. Supported syntax
includes Notes, post/reader shares, open/publication articles, numeric/group chat
threads and explicit directory/profile classifications. Safe custom `/p/slug`
candidates require public-DNS fetching followed by an exact domain/publication
match in authoritative Substack public-profile data. HTML canonical tags alone
cannot authorize a publication. `enrichSubstackUrl` aliases the normalized extractor.

Page/API origins are Substack hosts; image/media/caption origins additionally
include Substack CDN, the two named Substack S3 buckets and stream.mux.com.
Transport pins public DNS and validates each redirect. Custom discovery initially
stays on its exact origin. Credential-bearing URLs, unsafe protocols/ports and
private addresses are rejected. Requests are bounded and cancellable.

Images are decoded with a pixel limit. Media refreshes the selected stored upload
ID and uses the public source endpoint; downloads are bounded and probed. Source
captions come from metadata attached to the selected upload. Posters remain
images, not videos. Speech stays in the server's shared jobs/provider configuration.

Body: 100,000 characters; images/attachments: 50; links: 100. Caption text: 1M
characters/20,000 genuine segments. Comment acquisition: at most five bounded
pages/500 retained, always explicitly partial. The shared service handles file
storage, text/JSON exports, download queues, cancellation, budgets and expiry.

See [review evidence](../../docs/verification/substack/README.md) for dated fixture,
live-provider, protected retrieval and actual-client distinctions and remaining
acceptance gaps. Group-thread live coverage and unrestricted discussion access are
not claimed. Never commit acquisition signatures or preview grants.
