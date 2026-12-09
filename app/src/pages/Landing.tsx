import { Icon } from '../components/ui';
import { href } from '../lib/router';
import { useSession } from '../lib/auth';

function PhoneMock() {
  const tiles = ['bg-pink', 'bg-lemon', 'bg-ink', 'bg-pink-soft', 'bg-lemon-soft', 'bg-pink'];
  return (
    <div className="relative mx-auto w-[280px] sm:w-[310px]" aria-hidden="true">
      <div className="floaty absolute -left-6 top-12 z-10 rotate-[-6deg] rounded-full border-[1.5px] border-ink bg-lemon px-3 py-1.5 text-xs font-bold pop" style={{ ['--r' as any]: '-6deg' }}><Icon name="favorite" fill className="mr-1 align-[-5px] text-pink" size={18} />Wish saved</div>
      <div className="floaty absolute -right-4 bottom-24 z-10 rounded-full border-[1.5px] border-ink bg-paper px-3 py-1.5 text-xs font-bold pop" style={{ ['--r' as any]: '5deg', animationDelay: '1.2s' }}><Icon name="check_circle" fill className="mr-1 align-[-5px] text-ok" size={18} />48 / 48 photos</div>
      <div className="rounded-[38px] border-[2px] border-ink bg-ink p-2.5 shadow-[10px_10px_0_0_var(--color-pink)]">
        <div className="overflow-hidden rounded-[28px] bg-cream">
          <div className="flex items-center justify-between border-b border-line bg-lemon px-4 py-3"><span className="wordmark text-[13px]">Asha &amp; Ravi</span><span className="mono">20 Dec</span></div>
          <div className="space-y-3 p-4">
            <div className="rounded-xl border-[1.5px] border-dashed border-ink bg-paper p-4 text-center"><Icon name="add_photo_alternate" size={30} /><div className="mt-1 text-sm font-bold">Add your photos</div><div className="mono text-muted">tap to choose</div></div>
            <div className="grid grid-cols-3 gap-1.5">{tiles.map((c, i) => <div key={i} className={`aspect-square rounded-lg border border-ink ${c}`} />)}</div>
            <div><div className="mb-1 flex justify-between text-[11px] font-semibold"><span>Uploading</span><span className="mono">6 of 6</span></div><div className="h-2.5 overflow-hidden rounded-full border border-ink bg-paper"><div className="h-full w-full bg-pink" /></div></div>
            <div className="rounded-xl bg-lemon-soft p-3 text-xs"><b>Meena:</b> Wishing you a lifetime of joy!</div>
          </div>
        </div>
      </div>
    </div>
  );
}

const steps = [
  { icon: 'qr_code_2', t: 'Scan the QR', d: 'Print the QR on table cards. Guests scan it with the normal phone camera. Nothing to install, no account.' },
  { icon: 'add_photo_alternate', t: 'Pick and send', d: 'Guests choose photos, add their name and a wish. Photos shrink on the phone and upload one by one, with a retry for every photo.' },
  { icon: 'photo_library', t: 'The couple gets it all', d: 'A private gallery of every photo and wish, with big previews and one-tap downloads of the originals.' },
];
const features = [
  { icon: 'cloud_done', t: 'Uploads that do not get lost', d: 'A photo stays on the guest\'s phone until the server confirms it. Bad signal at the venue? It keeps retrying.' },
  { icon: 'favorite', t: 'Wishes from everyone', d: 'Guests leave a message. The couple reads them all in one place and the photographer can export them.' },
  { icon: 'lock', t: 'Private by design', d: 'Photos sit in a private Google Drive folder. The gallery opens only for the couple\'s Google account or their secret link.' },
  { icon: 'download', t: 'Download everything', d: 'Open any photo large, download one, or download all of them in zip batches. No sign-in to Drive needed.' },
  { icon: 'phone_iphone', t: 'Made for phones', d: 'iPhone and Android friendly. Big HEIC photos are converted and resized on the phone before sending.' },
  { icon: 'savings', t: 'Costs nothing', d: 'Runs on free Google and GitHub tools, with a private Drive workspace for each photographer account. No subscription, no card.' },
];

export function Landing() {
  const s = useSession();
  return (
    <div>
      {/* HERO */}
      <section className="relative overflow-hidden border-b-[1.5px] border-ink bg-lemon">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-pink opacity-90" /><div className="pointer-events-none absolute -bottom-20 left-1/3 h-52 w-52 rotate-12 rounded-[40px] border-[1.5px] border-ink bg-paper/60" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 md:grid-cols-[1.15fr_1fr] md:px-6 md:py-20">
          <div className="rise">
            <span className="chip chip-pink mb-5"><Icon name="auto_awesome" size={14} fill />Free wedding photo sharing</span>
            <h1 className="display text-[44px] sm:text-6xl lg:text-7xl">Every guest&rsquo;s photos. <span className="hl">One private</span> place.</h1>
            <p className="mt-5 max-w-xl text-lg text-ink-2">Guests scan a QR code and share photos and wishes from their own phones. The couple gets a private gallery with every original, ready to download.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a className="btn btn-pink pop min-h-[52px] px-7 text-base" href={href(s ? (s.role === 'admin' ? '/admin' : '/couple') : '/signin')}>{s ? 'Open my dashboard' : 'Sign in to start'}<Icon name="arrow_forward" size={20} /></a>
              <button className="btn min-h-[52px] bg-paper px-7 text-base" onClick={() => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' })}>See how it works</button>
            </div>
            <p className="mono mt-5 text-ink-2">Guests: just scan the QR code from the wedding. No sign-in.</p>
          </div>
          <div className="rise" style={{ animationDelay: '.15s' }}><PhoneMock /></div>
        </div>
      </section>

      {/* MARQUEE */}
      <div className="overflow-hidden border-b-[1.5px] border-ink bg-ink py-3 text-lemon" aria-hidden="true"><div className="no-scrollbar flex justify-center gap-8 whitespace-nowrap px-4 wordmark text-sm">{['Scan', 'Upload', 'Wish', 'Relive', 'Download'].map((w) => <span key={w} className="flex items-center gap-8">{w}<Icon name="favorite" fill className="text-pink" size={14} /></span>)}</div></div>

      {/* HOW */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 md:px-6 md:py-24">
        <h2 className="display text-4xl md:text-5xl">Three steps. <span className="hl">No app.</span></h2>
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {steps.map((x, i) => (
            <div key={x.t} className="card relative p-6 transition-transform hover:-translate-y-1 hover:shadow-[5px_5px_0_0_var(--color-ink)]">
              <span className="mono absolute right-5 top-5 text-muted">0{i + 1}</span>
              <span className="grid h-14 w-14 place-items-center rounded-2xl border-[1.5px] border-ink bg-lemon"><Icon name={x.icon} size={28} /></span>
              <h3 className="display mt-5 text-2xl">{x.t}</h3><p className="mt-2 text-muted">{x.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="scroll-mt-20 border-y-[1.5px] border-ink bg-cream-2">
        <div className="mx-auto max-w-6xl px-4 py-16 md:px-6 md:py-24">
          <h2 className="display text-4xl md:text-5xl">Built for the <span className="hl">messy, wonderful</span> wedding day.</h2>
          <div className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.t} className="flex gap-4"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-pink text-white"><Icon name={f.icon} size={22} /></span><div><h3 className="font-bold">{f.t}</h3><p className="mt-1 text-sm text-muted">{f.d}</p></div></div>
            ))}
          </div>
        </div>
      </section>

      {/* PRIVACY */}
      <section id="privacy" className="scroll-mt-20 bg-ink text-cream">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-2 md:px-6 md:py-24">
          <div><h2 className="display text-4xl text-lemon md:text-5xl" style={{ textShadow: '3px 3px 0 var(--color-pink)' }}>Your photos stay yours.</h2><p className="mt-5 max-w-md text-cream/80">Everything is stored in a private Google Drive workspace allocated to the photographer&rsquo;s account and shared view-only with the couple. There is no public photo link.</p></div>
          <ul className="space-y-4">
            {['Guests can add photos and wishes, but never see anyone else\'s.', 'The gallery opens only for the couple\'s Google account, or a secret link that is never sent to any server log.', 'The photographer can pause all uploads with one Emergency stop, or close a wedding at any time.', 'The couple\'s secret link can be replaced at any time. The old one stops working instantly.'].map((t) => <li key={t} className="flex gap-3"><Icon name="shield" fill className="mt-0.5 shrink-0 text-lemon" size={22} /><span className="text-cream/90">{t}</span></li>)}
          </ul>
        </div>
      </section>

      {/* FAQ */}
      <section className="mx-auto max-w-3xl px-4 py-16 md:px-6 md:py-20">
        <h2 className="display text-4xl">Questions</h2>
        <div className="mt-8 divide-y-[1.5px] divide-ink border-y-[1.5px] border-ink">
          {[
            ['Do guests need an account or an app?', 'No. They scan the QR code and the page opens in their phone browser.'],
            ['How many photos fit?', 'Each wedding has a photo limit set by the photographer. Photos use that account\'s private workspace in LOUD LEMONS\' Google Drive, within its available storage quota.'],
            ['What if the venue has bad signal?', 'Photos wait on the guest\'s phone and retry automatically. They are removed from the phone only after the server confirms they are saved.'],
            ['Who can see the photos?', 'The photographer and the couple. Guests only see their own upload progress.'],
          ].map(([q, a]) => <details key={q} className="group py-4"><summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold">{q}<Icon name="add" className="shrink-0 transition-transform group-open:rotate-45" /></summary><p className="mt-2 text-muted">{a}</p></details>)}
        </div>
      </section>

      <section className="border-t-[1.5px] border-ink bg-pink">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-14 text-white md:flex-row md:items-center md:px-6"><h2 className="display text-3xl md:text-5xl">Ready for the big day?</h2><a className="btn btn-lemon pop min-h-[52px] px-7 text-base text-ink" href={href(s ? '/admin' : '/signin')}>{s ? 'Open dashboard' : 'Sign in'}<Icon name="arrow_forward" size={20} /></a></div>
      </section>
    </div>
  );
}
