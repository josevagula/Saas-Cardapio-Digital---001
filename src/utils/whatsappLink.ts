// Digits with the country code (55), or null when the number can't be a
// Brazilian phone (area code + 8 or 9 digits).
export function normalizeWhatsappPhone(phone: string | null | undefined): string | null {
  let d = (phone ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2).replace(/^0+/, '');
  return /^[1-9][1-9]\d{8,9}$/.test(d) ? `55${d}` : null;
}

// api.whatsapp.com/send instead of wa.me for the same reason as the public
// menu's checkout (see PublicMenuPage): wa.me garbles emojis on some Androids.
export function whatsappMessageUrl(phone: string | null | undefined, text: string): string | null {
  const to = normalizeWhatsappPhone(phone);
  return to ? `https://api.whatsapp.com/send?phone=${to}&text=${encodeURIComponent(text)}` : null;
}
