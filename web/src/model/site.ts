// Where a page finds its relay and its preview origin, by the site it is open at: isbell.fmap.cn's
// relay and isbell.fmap.dev's carry the same spaces, and a page keeps to its own site's. A build may
// name others (globals.d.ts).

type Site = { relay: string; preview: string }

const siteOn = (domain: string): Site => ({
  relay: `wss://isbell.${domain}/v1/ws`,
  preview: `https://isbell-preview.${domain}`,
})

export const siteOf = (hostname: string): Site =>
  siteOn(hostname.endsWith('.fmap.cn') ? 'fmap.cn' : 'fmap.dev')
