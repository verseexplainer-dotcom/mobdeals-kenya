import { buildWhatsAppHandoffDraft, buildWhatsAppUrl, type HandoffProduct } from './handoff.ts';

type Locale = 'en' | 'sw';

interface CapabilitiesResponse {
  chatEnabled?: boolean;
  turnstileSiteKey?: string | null;
}

interface StoredMessage {
  role: 'user' | 'assistant';
  content: string;
  products?: Array<HandoffProduct & { conditionLabel: string; warranty: string; inStock: boolean }>;
}

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      theme?: 'light' | 'dark' | 'auto';
      size?: 'normal' | 'compact' | 'flexible';
      callback?: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ): string;
  reset(widgetId?: string): void;
  remove(widgetId?: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const COPY = {
  en: {
    eyebrow: 'MobDeals AI Assistant',
    title: 'Product & Store Help',
    badge: 'Read-only AI · EN/SW',
    disclosure:
      'AI responses are generated via Google Gemini or Cloudflare Workers AI using MobDeals catalogue and policy data. It cannot place orders, reserve stock, offer discounts, or check customer orders. Do not enter M-Pesa PINs, ID numbers, or personal details.',
    starters: [
      'Laptops under KES 30,000',
      'What warranty covers Ex-UK laptops?',
      'Delivery options outside Nairobi'
    ],
    productPromptPrefix: 'Tell me about this item and warranty:',
    placeholder: 'Ask about prices, specs, warranty, or delivery...',
    send: 'Send',
    sending: 'Thinking...',
    turnsLeft: (n: number) => `${n} of 8 questions left`,
    charCount: (n: number) => `${n}/600`,
    verifyLabel: 'Complete security check before your first message:',
    verifyWait: 'Please complete the security check above before sending.',
    verifyUnavailable: 'Security check could not load. Please continue on WhatsApp or refresh the page.',
    unavailableTitle: 'Live AI chat is unavailable right now',
    unavailableBody:
      'You can still prepare a quick WhatsApp message for our Nairobi team or explore our shop policies directly.',
    orderNotice: 'Checking an existing order? AI chat has no access to order records.',
    trackOrderLink: 'Order Status',
    humanButton: 'Talk to a human (WhatsApp)',
    humanHeading: 'Review & edit message for WhatsApp',
    humanNote: 'Phone numbers, emails, and PIN codes are scrubbed automatically before editing.',
    openWhatsApp: 'Open WhatsApp Chat',
    closeHuman: 'Back to assistant',
    resetSession: 'New chat',
    close: 'Close assistant',
    inStockNote: 'Catalog item · confirm live unit stock',
    outOfStockNote: 'Listed out of stock'
  },
  sw: {
    eyebrow: 'Msaidizi wa AI wa MobDeals',
    title: 'Msaada wa Bidhaa na Duka',
    badge: 'AI ya Kusoma Tu · EN/SW',
    disclosure:
      'Majibu ya AI yanatolewa na Google Gemini au Cloudflare Workers AI kwa kutumia orodha na sera za MobDeals. Haiwezi kuunda oda, kuhifadhi bidhaa, kutoa punguzo, au kuangalia oda za wateja. Usiandike PIN ya M-Pesa, namba ya kitambulisho, au taarifa binafsi.',
    starters: [
      'Laptop chini ya KES 30,000',
      'Dhamana ya laptop za Ex-UK ikoje?',
      'Usafirishaji nje ya Nairobi'
    ],
    productPromptPrefix: 'Nieleze kuhusu bidhaa hii na dhamana:',
    placeholder: 'Uliza kuhusu bei, sifa, dhamana, au usafirishaji...',
    send: 'Tuma',
    sending: 'Inajibu...',
    turnsLeft: (n: number) => `Maswali ${n} kati ya 8 yamebaki`,
    charCount: (n: number) => `${n}/600`,
    verifyLabel: 'Kamilisha uthibitisho wa usalama kabla ya swali la kwanza:',
    verifyWait: 'Tafadhali kamilisha uthibitisho wa usalama kwanza kabla ya kutuma.',
    verifyUnavailable: 'Uthibitisho wa usalama umeshindwa kupakia. Tafadhali tumia WhatsApp au pakia upya ukurasa.',
    unavailableTitle: 'Mazungumzo ya AI hayapatikani kwa sasa',
    unavailableBody:
      'Bado unaweza kuandaa ujumbe wa WhatsApp kwa timu yetu ya Nairobi au kuangalia kurasa za sera moja kwa moja.',
    orderNotice: 'Unafuatilia oda? Msaidizi wa AI haoni kumbukumbu za oda.',
    trackOrderLink: 'Fuatilia Oda',
    humanButton: 'Ongea na mhudumu (WhatsApp)',
    humanHeading: 'Kagua na hariri ujumbe wa WhatsApp',
    humanNote: 'Namba za simu, barua pepe, na PIN huondolewa kiotomatiki kabla ya kuhariri.',
    openWhatsApp: 'Fungua WhatsApp',
    closeHuman: 'Rudi kwa msaidizi',
    resetSession: 'Anza upya',
    close: 'Funga dirisha',
    inStockNote: 'Orodha · thibitisha upatikanaji dukani',
    outOfStockNote: 'Imeisha dukani'
  }
} as const;

let turnstileLoadPromise: Promise<TurnstileApi | null> | null = null;

function ensureTurnstileScript(): Promise<TurnstileApi | null> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (turnstileLoadPromise) return turnstileLoadPromise;

  turnstileLoadPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(window.turnstile ?? null);
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });

  return turnstileLoadPromise;
}

function getCurrentProductSlug(): string | undefined {
  const match = window.location.pathname.match(/^\/products\/([a-z0-9-]+?)(?:\.html)?\/?$/i);
  return match?.[1]?.toLowerCase();
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (typeof text === 'string') node.textContent = text;
  return node;
}

export class MobDealsChatController {
  private container: HTMLElement;
  private mode: 'drawer' | 'page';
  private whatsappNumber: string;
  private locale: Locale = 'en';
  private messages: StoredMessage[] = [];
  private matchedProducts: HandoffProduct[] = [];
  private sessionToken = '';
  private turnsRemaining = 8;
  private capabilities: CapabilitiesResponse | null = null;
  private capabilitiesLoaded = false;
  private turnstileToken = '';
  private turnstileWidgetId: string | null = null;
  private isSending = false;
  private showHandoffPanel = false;
  private activeAbort: AbortController | null = null;
  private returnFocusTo: HTMLElement | null = null;
  private isOpen = false;

  // Mounted interactive nodes
  private logEl!: HTMLElement;
  private inputEl!: HTMLTextAreaElement;
  private charCountEl!: HTMLElement;
  private turnsEl!: HTMLElement;
  private sendBtn!: HTMLButtonElement;
  private statusEl!: HTMLElement;
  private startersEl!: HTMLElement;
  private turnstileBox!: HTMLElement;
  private handoffBox!: HTMLElement;
  private handoffTextarea!: HTMLTextAreaElement;
  private handoffOpenLink!: HTMLAnchorElement;

  constructor(container: HTMLElement, options: { mode: 'drawer' | 'page'; whatsappNumber: string }) {
    this.container = container;
    this.mode = options.mode;
    this.whatsappNumber = options.whatsappNumber;
    this.renderShell();
  }

  public async open(triggerEl?: HTMLElement | null): Promise<void> {
    this.returnFocusTo = triggerEl ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    this.isOpen = true;
    this.container.hidden = false;
    if (this.mode === 'drawer') {
      this.container.setAttribute('aria-hidden', 'false');
    }
    await this.loadCapabilities();
    this.updateViewState();
    if (this.mode === 'drawer' && this.isOpen) this.container.querySelector<HTMLButtonElement>('[data-chat-close]')?.focus();
  }

  public close(): void {
    if (this.mode === 'page') return;
    this.activeAbort?.abort();
    this.isOpen = false;
    this.container.hidden = true;
    this.container.setAttribute('aria-hidden', 'true');
    this.returnFocusTo?.focus();
  }

  public isOpened(): boolean {
    return this.isOpen || this.mode === 'page';
  }

  private async loadCapabilities(): Promise<void> {
    if (this.capabilitiesLoaded) return;
    this.capabilitiesLoaded = true;
    try {
      const response = await fetch('/api/capabilities', { cache: 'no-store' });
      if (!response.ok) {
        this.capabilities = { chatEnabled: false };
      } else {
        this.capabilities = (await response.json()) as CapabilitiesResponse;
      }
    } catch {
      this.capabilities = { chatEnabled: false };
    }

    if (this.capabilities?.chatEnabled && this.capabilities.turnstileSiteKey) {
      await this.mountTurnstile(this.capabilities.turnstileSiteKey);
    }
  }

  private async mountTurnstile(siteKey: string): Promise<void> {
    const api = await ensureTurnstileScript();
    if (!api) {
      this.setStatus(COPY[this.locale].verifyUnavailable);
      return;
    }
    const mountTarget = this.turnstileBox.querySelector<HTMLElement>('[data-chat-turnstile-slot]');
    if (!mountTarget) return;

    mountTarget.innerHTML = '';
    this.turnstileWidgetId = api.render(mountTarget, {
      sitekey: siteKey,
      action: 'chat_assistant',
      theme: 'light',
      size: window.innerWidth < 355 ? 'compact' : 'flexible',
      callback: (token: string) => {
        this.turnstileToken = token;
        this.setStatus('');
        this.updateViewState();
      },
      'expired-callback': () => {
        this.turnstileToken = '';
        this.updateViewState();
      },
      'error-callback': () => {
        this.turnstileToken = '';
        this.setStatus(COPY[this.locale].verifyWait);
        this.updateViewState();
      }
    });
  }

  private renderShell(): void {
    this.container.innerHTML = '';
    const wrapperClass =
      this.mode === 'drawer'
        ? 'fixed bottom-4 right-3 sm:right-6 z-50 flex max-h-[min(90dvh,42rem)] w-[min(25rem,calc(100vw-1.5rem))] flex-col overflow-y-auto rounded-[1.25rem] border border-ses-line bg-[#ffffff] text-[#061b2b] shadow-[0_24px_60px_rgba(6,27,43,0.28)]'
        : 'mx-auto flex w-full max-w-3xl flex-col overflow-y-auto rounded-[1.25rem] border border-ses-line bg-[#ffffff] text-[#061b2b] shadow-soft';

    const shell = el('section', wrapperClass);
    if (this.mode === 'drawer') {
      shell.setAttribute('role', 'dialog');
      shell.setAttribute('aria-modal', 'true');
      shell.setAttribute('aria-labelledby', 'mobdeals-chat-title');
    } else {
      shell.setAttribute('aria-labelledby', 'mobdeals-chat-title');
    }

    // Header
    const header = el('div', 'flex items-start justify-between gap-3 border-b border-[#dbe8eb] bg-[#061b2b] px-4 py-3 text-white');
    const titleWrap = el('div', 'min-w-0');
    const eyebrow = el('p', 'text-[0.68rem] font-bold uppercase tracking-[0.12em] text-[#27f2dc]');
    eyebrow.dataset.copyKey = 'eyebrow';
    const title = el('h2', 'mt-0.5 text-base font-bold leading-snug text-white');
    title.id = 'mobdeals-chat-title';
    title.dataset.copyKey = 'title';
    const badge = el('span', 'mt-1 inline-block rounded-full bg-white/10 px-2 py-0.5 text-[0.68rem] font-semibold text-[#d3e6eb]');
    badge.dataset.copyKey = 'badge';
    titleWrap.append(eyebrow, title, badge);

    const headerActions = el('div', 'flex shrink-0 items-center gap-1.5');
    const langGroup = el('div', 'flex rounded-full border border-white/20 bg-white/5 p-0.5 text-[0.72rem] font-bold');
    const enBtn = el('button', 'min-h-11 min-w-11 rounded-full px-2 py-1 transition-colors', 'EN');
    enBtn.type = 'button';
    enBtn.dataset.chatLang = 'en';
    const swBtn = el('button', 'min-h-11 min-w-11 rounded-full px-2 py-1 transition-colors', 'SW');
    swBtn.type = 'button';
    swBtn.dataset.chatLang = 'sw';
    langGroup.append(enBtn, swBtn);

    enBtn.addEventListener('click', () => {
      this.locale = 'en';
      this.updateViewState();
    });
    swBtn.addEventListener('click', () => {
      this.locale = 'sw';
      this.updateViewState();
    });

    headerActions.append(langGroup);

    if (this.mode === 'drawer') {
      const closeBtn = el(
        'button',
        'inline-flex size-11 items-center justify-center rounded-full border border-white/20 text-lg leading-none text-white hover:bg-white/10',
        '×'
      );
      closeBtn.type = 'button';
      closeBtn.dataset.chatClose = 'true';
      closeBtn.addEventListener('click', () => this.close());
      headerActions.append(closeBtn);
    }

    header.append(titleWrap, headerActions);

    // Body scroll region
    const body = el(
      'div',
      this.mode === 'drawer'
        ? 'flex min-h-32 flex-1 flex-col gap-3 overflow-y-auto bg-[#f2f8fa] p-4'
        : 'flex min-h-[22rem] flex-1 flex-col gap-4 overflow-y-auto bg-[#f2f8fa] p-4 sm:p-6'
    );

    const disclosure = el(
      'div',
      'rounded-xl border border-[#cfe0e6] bg-[#e4f2f4] p-3 text-xs leading-5 text-[#223c47]'
    );
    disclosure.dataset.copyKey = 'disclosure';

    const orderNoticeRow = el('div', 'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dbe8eb] bg-white px-3 py-2 text-xs text-[#475f69]');
    const orderNoticeText = el('span');
    orderNoticeText.dataset.copyKey = 'orderNotice';
    const orderLink = el('a', 'font-bold text-[#006365] underline underline-offset-2');
    orderLink.href = '/track-order';
    orderLink.dataset.copyKey = 'trackOrderLink';
    orderNoticeRow.append(orderNoticeText, orderLink);

    this.startersEl = el('div', 'flex flex-wrap gap-2');
    this.logEl = el('div', 'flex flex-col gap-3 [overflow-wrap:anywhere]');
    this.logEl.setAttribute('aria-live', 'polite');

    // Handoff editor panel (hidden until toggled)
    this.handoffBox = el('div', 'hidden flex-col gap-2 rounded-xl border border-[#25d366]/60 bg-white p-3 shadow-xs');
    const handoffHeader = el('div', 'flex items-center justify-between gap-2');
    const handoffTitle = el('p', 'text-xs font-bold text-[#061b2b]');
    handoffTitle.dataset.copyKey = 'humanHeading';
    const closeHumanBtn = el('button', 'text-xs font-semibold text-[#006365] underline');
    closeHumanBtn.type = 'button';
    closeHumanBtn.dataset.copyKey = 'closeHuman';
    closeHumanBtn.addEventListener('click', () => {
      this.showHandoffPanel = false;
      this.updateViewState();
    });
    handoffHeader.append(handoffTitle, closeHumanBtn);

    const handoffNote = el('p', 'text-[0.72rem] text-[#475f69]');
    handoffNote.dataset.copyKey = 'humanNote';

    this.handoffTextarea = el(
      'textarea',
      'min-h-24 w-full rounded-lg border border-[#cfe0e6] bg-[#f8fbfc] p-2.5 text-xs leading-5 text-[#061b2b] focus:border-[#006365] focus:outline-none'
    );
    this.handoffTextarea.rows = 4;
    this.handoffTextarea.addEventListener('input', () => {
      this.handoffOpenLink.href = buildWhatsAppUrl(this.whatsappNumber, this.handoffTextarea.value);
    });

    this.handoffOpenLink = el(
      'a',
      'inline-flex min-h-11 items-center justify-center rounded-full bg-[#25d366] px-4 text-xs font-bold text-[#061b2b] hover:bg-[#1fb858]'
    );
    this.handoffOpenLink.target = '_blank';
    this.handoffOpenLink.rel = 'noreferrer';
    this.handoffOpenLink.dataset.copyKey = 'openWhatsApp';

    this.handoffBox.append(handoffHeader, handoffNote, this.handoffTextarea, this.handoffOpenLink);

    body.append(disclosure, orderNoticeRow, this.startersEl, this.logEl, this.handoffBox);

    // Footer / composer
    const footer = el('div', 'shrink-0 border-t border-[#dbe8eb] bg-white p-3');

    this.turnstileBox = el('div', 'mb-2.5 hidden rounded-lg bg-[#f2f8fa] py-2');
    const turnstileLabel = el('p', 'mb-1.5 text-[0.72rem] font-semibold text-[#223c47]');
    turnstileLabel.dataset.copyKey = 'verifyLabel';
    const turnstileSlot = el('div');
    turnstileSlot.dataset.chatTurnstileSlot = 'true';
    this.turnstileBox.append(turnstileLabel, turnstileSlot);

    this.statusEl = el('p', 'mb-2 hidden rounded-lg bg-[#fff4ed] px-2.5 py-1.5 text-xs font-medium text-[#8a340f]');
    this.statusEl.setAttribute('role', 'status');

    const form = el('form', 'flex flex-col gap-2');
    this.inputEl = el(
      'textarea',
      'w-full resize-none rounded-xl border border-[#cfe0e6] bg-[#f2f8fa] px-3 py-2 text-sm text-[#061b2b] placeholder:text-[#5c747e] focus:border-[#006365] focus:bg-white focus:outline-none'
    );
    this.inputEl.rows = 2;
    this.inputEl.disabled = true;
    this.inputEl.maxLength = 600;
    this.inputEl.addEventListener('input', () => this.updateCounters());
    this.inputEl.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        void this.handleSubmit();
      }
    });

    const metaRow = el('div', 'flex items-center justify-between gap-2 text-[0.72rem] text-[#475f69]');
    this.turnsEl = el('span');
    this.charCountEl = el('span', 'tabular-nums');
    metaRow.append(this.turnsEl, this.charCountEl);

    const actionRow = el('div', 'flex flex-wrap items-center justify-between gap-2');
    const leftActions = el('div', 'flex flex-wrap items-center gap-2');
    const humanBtn = el(
      'button',
      'inline-flex min-h-11 items-center rounded-full border border-[#25d366] bg-[#eafbf0] px-3 text-xs font-bold text-[#064e3b] hover:bg-[#d1f7df]'
    );
    humanBtn.type = 'button';
    humanBtn.dataset.copyKey = 'humanButton';
    humanBtn.addEventListener('click', () => {
      this.openHandoffEditor();
    });

    const resetBtn = el('button', 'text-xs font-semibold text-[#475f69] underline hover:text-[#061b2b]');
    resetBtn.type = 'button';
    resetBtn.dataset.copyKey = 'resetSession';
    resetBtn.addEventListener('click', () => this.resetConversation());
    leftActions.append(humanBtn, resetBtn);

    this.sendBtn = el(
      'button',
      'inline-flex min-h-11 items-center justify-center rounded-full bg-[#ff6430] px-5 text-xs font-bold text-[#061b2b] hover:bg-[#ff7b4f] disabled:cursor-not-allowed disabled:opacity-50'
    );
    this.sendBtn.type = 'submit';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.handleSubmit();
    });

    actionRow.append(leftActions, this.sendBtn);
    form.append(this.inputEl, metaRow, actionRow);
    footer.append(this.turnstileBox, this.statusEl, form);

    shell.dataset.clarityMask = 'true';
    shell.append(header, body, footer);
    this.container.append(shell);

    if (this.mode === 'drawer') {
      document.addEventListener('keydown', (event) => {
        if (!this.isOpen) return;
        if (event.key === 'Tab') {
          const targets = Array.from(shell.querySelectorAll<HTMLElement>('button:enabled,textarea:enabled,a[href],iframe'))
            .filter(node => node.getClientRects().length);
          const first = targets[0];
          const last = targets.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
        if (event.key === 'Escape') {
          this.close();
        }
      });
    }

    this.updateViewState();
  }

  private setStatus(message: string): void {
    this.statusEl.textContent = message;
    this.statusEl.classList.toggle('hidden', !message);
  }

  private openHandoffEditor(): void {
    this.showHandoffPanel = true;
    const draft = buildWhatsAppHandoffDraft({
      locale: this.locale,
      messages: this.messages.map((m) => ({ role: m.role, content: m.content })),
      matchedProducts: this.matchedProducts,
      currentProductSlug: getCurrentProductSlug()
    });
    this.handoffTextarea.value = draft;
    this.handoffOpenLink.href = buildWhatsAppUrl(this.whatsappNumber, draft);
    this.updateViewState();
    this.handoffTextarea.focus();
  }

  private resetConversation(): void {
    this.activeAbort?.abort();
    this.messages = [];
    this.matchedProducts = [];
    this.sessionToken = '';
    this.turnsRemaining = 8;
    this.showHandoffPanel = false;
    this.setStatus('');
    if (this.turnstileWidgetId && window.turnstile) {
      window.turnstile.reset(this.turnstileWidgetId);
      this.turnstileToken = '';
    }
    this.renderMessages();
    this.updateViewState();
  }

  private updateCounters(): void {
    const copy = COPY[this.locale];
    this.turnsEl.textContent = copy.turnsLeft(this.turnsRemaining);
    this.charCountEl.textContent = copy.charCount(this.inputEl.value.length);
  }

  private updateViewState(): void {
    const copy = COPY[this.locale];

    this.container.querySelectorAll<HTMLElement>('[data-copy-key]').forEach((node) => {
      const key = node.dataset.copyKey as keyof typeof copy;
      const val = copy[key];
      if (typeof val === 'string') {
        node.textContent = val;
      }
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-chat-lang]').forEach((btn) => {
      const active = btn.dataset.chatLang === this.locale;
      btn.className = active
        ? 'min-h-11 min-w-11 rounded-full bg-[#27f2dc] px-2 py-1 text-[#061b2b]'
        : 'min-h-11 min-w-11 rounded-full px-2 py-1 text-white/80 hover:text-white';
    });

    const closeBtn = this.container.querySelector<HTMLButtonElement>('[data-chat-close]');
    if (closeBtn) closeBtn.setAttribute('aria-label', copy.close);

    this.inputEl.placeholder = copy.placeholder;
    this.inputEl.setAttribute('aria-label', copy.placeholder);
    this.handoffTextarea.setAttribute('aria-label', copy.humanHeading);
    this.sendBtn.textContent = this.isSending ? copy.sending : copy.send;
    this.updateCounters();

    // Starters
    this.startersEl.innerHTML = '';
    if (this.messages.length === 0) {
      const productSlug = getCurrentProductSlug();
      const starters: string[] = [...copy.starters];
      if (productSlug) {
        starters.unshift(`${copy.productPromptPrefix} ${productSlug.replace(/-/g, ' ')}`);
      }
      for (const promptText of starters) {
        const chip = el(
          'button',
          'rounded-full border border-[#cfe0e6] bg-white px-3 py-1.5 text-left text-xs font-semibold text-[#006365] hover:border-[#006365] hover:bg-[#e4f2f4]',
          promptText
        );
        chip.type = 'button';
        chip.addEventListener('click', () => {
          this.inputEl.value = promptText.slice(0, 600);
          this.updateCounters();
          this.inputEl.focus();
        });
        this.startersEl.append(chip);
      }
    }

    const aiReady = Boolean(this.capabilities?.chatEnabled);
    const needsTurnstile = aiReady && !this.sessionToken && Boolean(this.capabilities?.turnstileSiteKey);
    this.turnstileBox.classList.toggle('hidden', !needsTurnstile);

    this.handoffBox.classList.toggle('hidden', !this.showHandoffPanel);
    this.handoffBox.classList.toggle('flex', this.showHandoffPanel);

    if (this.capabilitiesLoaded && !aiReady && this.messages.length === 0) {
      this.logEl.innerHTML = '';
      const fallbackCard = el('div', 'rounded-xl border border-[#cfe0e6] bg-white p-3.5 text-xs leading-5 text-[#223c47]');
      const fTitle = el('p', 'font-bold text-[#061b2b]', copy.unavailableTitle);
      const fBody = el('p', 'mt-1 text-[#475f69]', copy.unavailableBody);
      const linkRow = el('div', 'mt-2.5 flex flex-wrap gap-2');
      for (const [label, href] of [
        ['Shop', '/shop'],
        ['Delivery', '/delivery'],
        ['Warranty', '/warranty'],
        ['Nairobi Store', '/store']
      ]) {
        const a = el('a', 'rounded-full border border-[#cfe0e6] px-2.5 py-1 font-semibold text-[#006365] hover:bg-[#e4f2f4]', label);
        a.href = href;
        linkRow.append(a);
      }
      fallbackCard.append(fTitle, fBody, linkRow);
      this.logEl.append(fallbackCard);
    }

    const canSend =
      !this.isSending &&
      aiReady &&
      this.turnsRemaining > 0 &&
      (!needsTurnstile || Boolean(this.turnstileToken));
    this.sendBtn.disabled = !canSend;
    this.inputEl.disabled = !aiReady || this.turnsRemaining <= 0;
    this.inputEl.readOnly = this.isSending;
  }

  private renderMessages(): void {
    const copy = COPY[this.locale];
    this.logEl.innerHTML = '';

    for (const msg of this.messages) {
      const bubbleWrap = el('div', msg.role === 'user' ? 'flex justify-end' : 'flex flex-col items-start gap-2');
      const bubble = el(
        'div',
        msg.role === 'user'
          ? 'max-w-[85%] rounded-2xl rounded-br-sm bg-[#061b2b] px-3.5 py-2.5 text-xs leading-5 text-white whitespace-pre-wrap'
          : 'max-w-[92%] rounded-2xl rounded-bl-sm border border-[#cfe0e6] bg-white px-3.5 py-2.5 text-xs leading-5 text-[#061b2b] whitespace-pre-wrap'
      );
      bubble.textContent = msg.content || '...';
      bubbleWrap.append(bubble);

      if (msg.role === 'assistant' && msg.products && msg.products.length > 0) {
        const cards = el('div', 'grid w-full max-w-[95%] gap-1.5');
        for (const item of msg.products) {
          const card = el(
            'a',
            'flex flex-col gap-0.5 rounded-xl border border-[#cfe0e6] bg-white p-2.5 text-xs hover:border-[#006365]'
          );
          card.href = `/products/${item.slug}`;
          const nameLine = el('span', 'font-bold text-[#061b2b]', item.name);
          const priceLine = el(
            'span',
            'font-bold text-[#006365]',
            `KES ${item.priceKes.toLocaleString('en-KE')} · ${item.conditionLabel}`
          );
          const metaLine = el(
            'span',
            'text-[0.7rem] text-[#475f69]',
            `${item.warranty} · ${item.inStock ? copy.inStockNote : copy.outOfStockNote}`
          );
          card.append(nameLine, priceLine, metaLine);
          cards.append(card);
        }
        bubbleWrap.append(cards);
      }

      this.logEl.append(bubbleWrap);
    }

    const body = this.logEl.parentElement!;
    if (this.mode === 'drawer') body.scrollTop = body.scrollHeight;
  }

  private async handleSubmit(): Promise<void> {
    if (this.isSending) return;
    const copy = COPY[this.locale];
    const promptText = this.inputEl.value.trim();
    if (!promptText || promptText.length > 600) return;

    if (!this.capabilities?.chatEnabled) {
      this.openHandoffEditor();
      return;
    }

    if (!this.sessionToken && this.capabilities.turnstileSiteKey && !this.turnstileToken) {
      this.setStatus(copy.verifyWait);
      return;
    }

    this.setStatus('');
    this.isSending = true;
    this.inputEl.value = '';
    this.messages.push({ role: 'user', content: promptText });
    const assistantMsg: StoredMessage = { role: 'assistant', content: '', products: [] };
    this.messages.push(assistantMsg);
    this.renderMessages();
    this.updateViewState();

    this.activeAbort = new AbortController();
    let streamErrorOccurred = false;
    let complete = false;

    try {
      const payloadMessages = this.messages
        .slice(-4, -1)
        .map((m) => ({ role: m.role, content: m.content }));

      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };
      if (this.sessionToken) {
        headers['X-Chat-Session'] = this.sessionToken;
      }

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          locale: this.locale,
          turnstileToken: this.sessionToken ? undefined : this.turnstileToken,
          currentProductSlug: getCurrentProductSlug(),
          messages: payloadMessages
        }),
        signal: this.activeAbort.signal
      });

      if (!response.ok || !response.body) {
        let errorText: string = copy.unavailableTitle;
        try {
          const errJson = (await response.json()) as { error?: { message?: string; code?: string } };
          if (errJson?.error?.message) errorText = errJson.error.message;
          if (errJson?.error?.code === 'turnstile_failed') {
            this.sessionToken = '';
            this.turnstileToken = '';
            if (this.turnstileWidgetId && window.turnstile) {
              window.turnstile.reset(this.turnstileWidgetId);
            }
          }
        } catch {
          // Non-JSON error response
        }
        this.messages.pop();
        this.messages.pop();
        this.inputEl.value = promptText;
        this.setStatus(errorText);
        this.renderMessages();
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (line.startsWith('event:')) {
            currentEvent = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;
            let data: Record<string, unknown>;
            try {
              data = JSON.parse(rawJson) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (currentEvent === 'session') {
              if (typeof data.token === 'string') {
                this.sessionToken = data.token;
              }
              if (typeof data.turnsRemaining === 'number') {
                this.turnsRemaining = data.turnsRemaining;
              }
            } else if (currentEvent === 'products' && Array.isArray(data.items)) {
              assistantMsg.products = data.items as StoredMessage['products'];
              for (const item of assistantMsg.products ?? []) {
                this.matchedProducts.push({ slug: item.slug, name: item.name, priceKes: item.priceKes });
              }
              this.renderMessages();
            } else if (currentEvent === 'delta' && typeof data.text === 'string') {
              assistantMsg.content += data.text;
              this.renderMessages();
            } else if (currentEvent === 'done') {
              complete = true;
              if (typeof data.turnsRemaining === 'number') {
                this.turnsRemaining = data.turnsRemaining;
              }
            } else if (currentEvent === 'error') {
              streamErrorOccurred = true;
              if (typeof data.message === 'string') {
                this.setStatus(data.message);
              }
            }
          }
        }
      }
      if (!complete && !streamErrorOccurred) throw new Error('Incomplete reply');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        streamErrorOccurred = true;
        this.setStatus('Connection interrupted. Please retry or continue on WhatsApp.');
      }
    } finally {
      if ((streamErrorOccurred || this.activeAbort?.signal.aborted) && !assistantMsg.content.trim()) {
        if (this.messages.at(-1) === assistantMsg) {
          this.messages.pop();
          this.messages.pop();
          if (streamErrorOccurred && !this.inputEl.value) {
            this.inputEl.value = promptText;
          }
        }
      }
      this.isSending = false;
      this.activeAbort = null;
      this.renderMessages();
      this.updateViewState();
    }
  }
}

let drawerInstance: MobDealsChatController | null = null;

export async function openChatDrawer(triggerEl?: HTMLElement | null): Promise<void> {
  const host = document.querySelector<HTMLElement>('[data-chat-drawer-host]');
  if (!host) return;

  if (!drawerInstance) {
    const whatsappNumber = host.dataset.whatsappNumber || '254701499849';
    drawerInstance = new MobDealsChatController(host, { mode: 'drawer', whatsappNumber });
  }

  await drawerInstance.open(triggerEl);
}

export async function mountChatPage(): Promise<void> {
  const root = document.querySelector<HTMLElement>('[data-chat-page-root]');
  if (!root) return;

  const whatsappNumber = root.dataset.whatsappNumber || '254701499849';
  const controller = new MobDealsChatController(root, { mode: 'page', whatsappNumber });
  await controller.open();
}
