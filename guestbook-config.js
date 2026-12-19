export const guestbookConfig = {
  endpoint: globalThis.location?.origin === 'https://yserena60-yyy.github.io'
    ? 'https://kxaeehkaloqvbvnzcdrd.supabase.co/functions/v1/guestbook'
    : '',
  turnstileSiteKey: '0x4AAAAAAG3ifDNtrr2GE7R2',
};
