// dataLayer du site (plan de marquage : voir README, section « Tracking »).
// Seul generate_lead contient des données personnelles (nom, email, téléphone, code postal) :
// à n'utiliser que dans des tags autorisés à les recevoir (ex. conversions améliorées Google Ads),
// avec le consentement du visiteur. Ne jamais les envoyer à GA4 (interdit par ses conditions).

type DataLayerEvent = Record<string, unknown> & { event: string };

declare global {
  interface Window {
    dataLayer: unknown[];
    amplitude?: {
      track: (eventType: string, eventProperties?: Record<string, unknown>) => { promise: Promise<unknown> };
    };
  }
}

export function track(data: DataLayerEvent): void {
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push(data);
}

/**
 * Pousse un événement puis exécute `next` quand GTM a fini de traiter l'événement
 * (eventCallback), ou au bout de `timeout` ms si aucun tag manager n'est chargé.
 */
export function trackThen(data: DataLayerEvent, next: () => void, timeout = 1000): void {
  let done = false;
  const go = () => {
    if (!done) {
      done = true;
      next();
    }
  };
  track({ ...data, eventCallback: go, eventTimeout: timeout });
  setTimeout(go, timeout + 100);
}

/**
 * Numéro français au format international E.164 (+33XXXXXXXXX), ou '' si le numéro n'est pas reconnu.
 * Accepte 06 12 34 56 78, 06.12.34.56.78, +33 6 12 34 56 78, 0033612345678, +33 (0)6 12 34 56 78.
 */
export function toE164FR(raw: string): string {
  let d = raw.replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
  if (d.startsWith('00')) d = '+' + d.slice(2);
  if (d.startsWith('+33')) d = d.slice(3);
  else if (d.startsWith('+')) return ''; // numéro étranger : non géré
  if (d.startsWith('0')) d = d.slice(1);
  return /^[1-9]\d{8}$/.test(d) ? `+33${d}` : '';
}

/** Code postal à 5 chiffres trouvé dans le texte saisi (« 21910 », « Saulon 21910 »…), ou ''. */
export function extractPostalCode(raw: string): string {
  return raw.match(/\b\d{5}\b/)?.[0] ?? '';
}

const SOCIAL_HOSTS = /(^|\.)(instagram\.com|facebook\.com|fb\.com|linkedin\.com|youtube\.com|tiktok\.com|pinterest\.[a-z]+|x\.com|twitter\.com)$/;
const GOOGLE_HOSTS = /(^|\.)(maps\.app\.goo\.gl|g\.page|goo\.gl|google\.[a-z.]+)$/;

/** Zone de la page où se trouve le lien (data-cta-location en priorité). */
function linkLocation(link: Element): string {
  return (
    link.closest<HTMLElement>('[data-cta-location]')?.dataset.ctaLocation ??
    (link.closest('.site-header') ? 'header' : link.closest('.site-footer') ? 'footer' : link.closest('.mobile-bar') ? 'mobile_bar' : 'content')
  );
}

/**
 * Type de lien pour l'événement Amplitude « Link Clicked », par ordre de priorité :
 * phone, email, social, google_reviews, header_nav, footer_nav, quote, internal, external.
 */
function linkType(link: HTMLAnchorElement): string {
  const href = link.getAttribute('href') ?? '';
  if (href.startsWith('tel:')) return 'phone';
  if (href.startsWith('mailto:')) return 'email';
  if (SOCIAL_HOSTS.test(link.hostname)) return 'social';
  if (GOOGLE_HOSTS.test(link.hostname)) return 'google_reviews';
  if (link.closest('.site-header')) return 'header_nav';
  if (link.closest('.site-footer')) return 'footer_nav';
  const internal = link.origin === location.origin;
  if (internal && /\/devis\/?$/.test(link.pathname)) return 'quote';
  return internal ? 'internal' : 'external';
}

/**
 * Pour chaque clic sur un lien : « Link Clicked » dans Amplitude et `link_click` dans le dataLayer,
 * avec les mêmes propriétés. Aucune donnée personnelle.
 */
export function initLinkTracking(): void {
  document.addEventListener('click', (e) => {
    const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link) return;
    const href = link.getAttribute('href') ?? '';
    const isScheme = /^(tel|mailto):/.test(href);
    const props = {
      link_type: linkType(link),
      link_location: linkLocation(link),
      link_text: (link.textContent?.replace(/\s+/g, ' ').trim() || link.getAttribute('aria-label') || '').slice(0, 100),
      // href complet et absolu (protocole, domaine, chemin, paramètres, ancre) ; tel:/mailto: tels quels.
      link_url: link.href,
      link_domain: isScheme ? null : link.hostname,
      is_external: !isScheme && link.origin !== location.origin,
    };
    window.amplitude?.track('Link Clicked', props);
    track({ event: 'link_click', ...props });
  });
}

/** Écoute les clics sur les CTA principaux : devis, téléphone, email. */
export function initCtaTracking(): void {
  document.addEventListener('click', (e) => {
    const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link) return;
    const href = link.getAttribute('href') ?? '';
    const ctaType = href.startsWith('tel:')
      ? 'phone'
      : href.startsWith('mailto:')
        ? 'email'
        : /\/devis\/?(\?|$)/.test(link.pathname) && link.origin === location.origin
          ? 'quote'
          : null;
    if (!ctaType) return;
    if (ctaType === 'quote') window.amplitude?.track('Quote CTA Clicked', { link_url: link.href });

    const ctaLocation = linkLocation(link);

    track({
      event: 'cta_click',
      cta_type: ctaType,
      cta_location: ctaLocation,
      cta_text: link.textContent?.replace(/\s+/g, ' ').trim().slice(0, 100) ?? '',
      link_url: link.href,
    });
  });
}
