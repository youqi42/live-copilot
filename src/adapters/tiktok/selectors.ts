// Every TikTok LIVE Manager selector, label and magic string lives here.
// When TikTok changes the page, this file (and fiber.ts) is where the fix goes.

export const TIKTOK = {
  platformId: 'tiktok-live-manager',
  livePathPrefix: '/streamer/live',

  /** Arco Design virtual lists: chat, purchases feed, cart/views feed. Classified by React data shape, text as fallback. */
  virtualList: '.arco-list-content.arco-list-virtual, .arco-list-virtual',
  activityMarkers: ['made a purchase'],
  engagementMarkers: ['added a product to cart', 'is viewing this product', 'are viewing this product'],
  /** item.type prefixes in the feeds (verified 2026-11-28): order_filter, add_to_cart_filter,
   *  open_product_detail_page_filter, follow_filter, requests_filter. */
  feedTypes: { orders: ['order'] },
  /** Badge type codes seen 2026-11-28: 1 in cart, 2 bought from you, 3 regular, 5 follower. */
  badgeTypes: { in_cart: 1, bought_this_live: 2, regular: 3, follower: 5 },
  productsFiberMaxDepth: 40,

  /** React internals. */
  fiberKeyPrefix: '__reactFiber$',
  /** How far up the fiber tree we look for the messages array. 2 levels from the list element on 2026-11-28. */
  fiberMaxDepth: 20,

  /** Badge labels. TikTok shows them in Chinese even with the UI in English. */
  badgeLabels: {
    in_cart: ['购物车中的商品', 'Item in cart', 'In cart'],
    regular: ['常客', 'Regular'],
    bought_this_live: ['直播客户', 'Bought in this LIVE', 'LIVE customer'],
  } as const,
  hostLabels: ['Host', '主播'],

  /** Analytics panel labels, matched by text, not position. */
  statsLabels: {
    gmv: ['Attributed GMV', 'GMV'],
    itemsSold: ['Attributed items sold', 'Items sold'],
    viewers: ['Current viewers', 'Viewers'],
    avgViewSec: ['Avg. viewing duration', 'Avg viewing duration'],
    productClicks: ['Product clicks'],
    tapThroughRate: ['Tap-through rate'],
  } as const,
  /** Two labels that must both be present for a block of text to count as the analytics panel. */
  statsAnchorLabels: ['Current viewers', 'Product clicks'],
  suggestionLabel: 'Suggestion',

  /** Product cards in the left list. */
  productStockPattern: /(In stock|Low stock)\s*:?\s*[\d,]+/i,
  productUnpinText: 'Unpin',

  /** Known one-tap preset comments. Also detected adaptively (same text from many users). */
  presetComments: ['¡Las mejores ofertas ya están aquí!'],

  /** Internal endpoints. Feature-flagged. Not used in step 1 (read-only). */
  api: {
    base: 'https://shop.tiktok.com',
    pathMarker: '/api/v1/streamer_desktop/',
    silence: '/api/v1/streamer_desktop/user/silence',
    sensitiveWordAdd: '/api/v1/streamer_desktop/sensitive_word_list/add',
    // unsilence, muted list, blocked list: captured at runtime in step 4.
  },
} as const;
