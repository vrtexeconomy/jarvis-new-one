const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Preset = {
  match: RegExp;
  tagline: string;
  cta: string;
  features: [string, string][];
  palette: [string, string, string]; // primary, accent, dark
  emoji: string;
};

const presets: Preset[] = [
  {
    match: /restaurant|cafe|coffee|bakery|pizza|bistro|food|burger|bar\b|grill|kitchen/i,
    tagline: "Fresh ingredients. Unforgettable flavor. Made for sharing.",
    cta: "Reserve a table",
    features: [
      ["Seasonal menu", "Dishes crafted daily from local, in-season ingredients."],
      ["Warm atmosphere", "A space designed for long conversations and good company."],
      ["Order online", "Pickup or delivery in minutes, straight from our kitchen."],
    ],
    palette: ["#e4572e", "#f3a712", "#1b1311"],
    emoji: "🍽️",
  },
  {
    match: /gym|fitness|yoga|crossfit|trainer|workout|pilates/i,
    tagline: "Stronger every day. Programs built around you.",
    cta: "Start free trial",
    features: [
      ["Expert coaches", "Certified trainers who build a plan around your goals."],
      ["Flexible classes", "From sunrise sessions to late-night workouts."],
      ["Track progress", "See your results week after week."],
    ],
    palette: ["#16a34a", "#84cc16", "#0b140d"],
    emoji: "💪",
  },
  {
    match: /dental|dentist|clinic|doctor|medical|health|therapy|chiropract|vet\b|care/i,
    tagline: "Gentle, modern care for the whole family.",
    cta: "Book an appointment",
    features: [
      ["Experienced team", "Trusted professionals who listen first."],
      ["Modern technology", "Comfortable, precise, and efficient treatment."],
      ["Same-week visits", "Fast scheduling when you need us most."],
    ],
    palette: ["#0ea5e9", "#22d3ee", "#07141c"],
    emoji: "🩺",
  },
  {
    match: /plumb|electric|roof|hvac|construction|landscap|clean|repair|contractor|paint|handyman|lawn/i,
    tagline: "Reliable work, honest pricing, done right the first time.",
    cta: "Get a free quote",
    features: [
      ["Licensed & insured", "Peace of mind on every single job."],
      ["Upfront pricing", "No surprises, no hidden fees."],
      ["Fast response", "Same-day service for urgent requests."],
    ],
    palette: ["#f59e0b", "#fb7185", "#14110a"],
    emoji: "🛠️",
  },
  {
    match: /salon|barber|beauty|spa|nail|hair|makeup|tattoo/i,
    tagline: "Look good. Feel even better.",
    cta: "Book your visit",
    features: [
      ["Skilled stylists", "Cuts and colors tailored to you."],
      ["Premium products", "Gentle, high-quality care you can feel."],
      ["Easy booking", "Pick a time that fits your day."],
    ],
    palette: ["#d946ef", "#f472b6", "#170b19"],
    emoji: "💇",
  },
  {
    match: /law|legal|attorney|account|consult|finance|insur|real estate|realtor|agency|firm/i,
    tagline: "Clear advice. Confident decisions. Results that last.",
    cta: "Schedule a consultation",
    features: [
      ["Proven expertise", "Years of experience across hundreds of cases."],
      ["Personal attention", "Direct access to the people doing your work."],
      ["Transparent process", "Know exactly where things stand, always."],
    ],
    palette: ["#6366f1", "#a78bfa", "#0c0d1c"],
    emoji: "⚖️",
  },
  {
    match: /app|software|saas|tech|ai\b|startup|platform|crypto|game|studio|digital|code/i,
    tagline: "Build faster. Ship smarter. Scale without limits.",
    cta: "Get early access",
    features: [
      ["Lightning fast", "Optimized for speed from the first click."],
      ["Built to scale", "Reliable infrastructure that grows with you."],
      ["Secure by default", "Your data stays yours. Always."],
    ],
    palette: ["#06b6d4", "#8b5cf6", "#070b14"],
    emoji: "🚀",
  },
];

const fallback: Preset = {
  match: /./,
  tagline: "Quality you can trust. Service you will love.",
  cta: "Get in touch",
  features: [
    ["Made with care", "Every detail considered, every customer valued."],
    ["Local & trusted", "Proudly serving our community for years."],
    ["Simple to start", "Reach out today and we will take it from there."],
  ],
  palette: ["#14b8a6", "#38bdf8", "#08131a"],
  emoji: "✨",
};

export function titleCase(s: string) {
  return s
    .trim()
    .replace(/^(a|an|the|my|our)\s+/i, "")
    .split(/\s+/)
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

export function generateSiteHtml(subjectRaw: string): { title: string; html: string } {
  const subject = subjectRaw.trim().slice(0, 80) || "Your Business";
  const preset = presets.find((p) => p.match.test(subject)) ?? fallback;
  const [primary, accent, dark] = preset.palette;
  const name = esc(titleCase(subject));
  const feats = preset.features
    .map(
      ([h, p]) => `<div class="card"><div class="dot"></div><h3>${esc(h)}</h3><p>${esc(p)}</p></div>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${name}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--p:${primary};--a:${accent};--d:${dark}}
body{font-family:Inter,system-ui,-apple-system,Segoe UI,sans-serif;background:var(--d);color:#f4f4f5;line-height:1.6}
a{color:inherit;text-decoration:none}
nav{display:flex;justify-content:space-between;align-items:center;padding:20px 6vw;position:sticky;top:0;background:${dark}ee;backdrop-filter:blur(10px);z-index:5}
.logo{font-weight:800;font-size:20px;letter-spacing:-.02em}
.logo span{color:var(--a)}
nav ul{display:flex;gap:28px;list-style:none;font-size:14px;color:#d4d4d8}
.btn{display:inline-block;background:linear-gradient(135deg,var(--p),var(--a));color:#fff;padding:14px 28px;border-radius:999px;font-weight:700;box-shadow:0 10px 30px -10px var(--p)}
.hero{padding:12vh 6vw 10vh;text-align:center;background:radial-gradient(60% 60% at 50% 0%,${primary}44,transparent 70%)}
.hero .badge{font-size:60px}
.hero h1{font-size:clamp(38px,7vw,76px);letter-spacing:-.04em;line-height:1.05;margin:12px 0 18px}
.hero h1 b{background:linear-gradient(135deg,var(--p),var(--a));-webkit-background-clip:text;color:transparent}
.hero p{max-width:620px;margin:0 auto 32px;color:#a1a1aa;font-size:19px}
section{padding:8vh 6vw}
h2{font-size:clamp(28px,4vw,42px);letter-spacing:-.03em;text-align:center;margin-bottom:40px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px}
.card{background:#ffffff0a;border:1px solid #ffffff14;border-radius:20px;padding:28px}
.card .dot{width:42px;height:42px;border-radius:12px;background:linear-gradient(135deg,var(--p),var(--a));margin-bottom:16px}
.card h3{margin-bottom:6px}.card p{color:#a1a1aa;font-size:15px}
.about{display:grid;grid-template-columns:1fr 1fr;gap:40px;align-items:center}
.about .img{aspect-ratio:4/3;border-radius:24px;background:linear-gradient(135deg,var(--p),var(--a));display:grid;place-items:center;font-size:90px}
.about p{color:#a1a1aa;margin-top:14px}
.stats{display:flex;gap:40px;margin-top:24px}.stats b{font-size:32px;display:block;color:var(--a)}
.cta{margin:0 6vw 8vh;padding:60px 30px;border-radius:28px;text-align:center;background:linear-gradient(135deg,${primary}55,${accent}33);border:1px solid #ffffff1a}
.cta h2{margin-bottom:12px}.cta p{color:#d4d4d8;margin-bottom:24px}
footer{padding:30px 6vw;border-top:1px solid #ffffff14;color:#71717a;font-size:14px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px}
@media(max-width:760px){nav ul{display:none}.about{grid-template-columns:1fr}}
</style></head><body>
<nav><div class="logo">${name.split(" ")[0]}<span>${name.split(" ").slice(1).join(" ") ? " " + name.split(" ").slice(1).join(" ") : "."}</span></div>
<ul><li>About</li><li>Services</li><li>Reviews</li><li>Contact</li></ul><a class="btn" href="#contact">${esc(preset.cta)}</a></nav>
<header class="hero"><div class="badge">${preset.emoji}</div><h1>Welcome to <b>${name}</b></h1><p>${esc(preset.tagline)}</p><a class="btn" href="#contact">${esc(preset.cta)}</a></header>
<section><h2>Why choose us</h2><div class="grid">${feats}</div></section>
<section><div class="about"><div class="img">${preset.emoji}</div><div><h2 style="text-align:left;margin-bottom:0">Our story</h2><p>${name} started with a simple idea: do things properly and treat people well. Today we are proud to serve a growing community of loyal customers.</p><div class="stats"><div><b>10+</b>Years</div><div><b>2k+</b>Customers</div><div><b>4.9★</b>Rating</div></div></div></div></section>
<section><h2>Loved by customers</h2><div class="grid">
<div class="card"><p>“Absolutely fantastic. Professional, friendly and quick. Highly recommend.”</p><h3 style="margin-top:12px;font-size:14px">— Sarah M.</h3></div>
<div class="card"><p>“Exceeded every expectation. We will definitely be back.”</p><h3 style="margin-top:12px;font-size:14px">— James T.</h3></div>
<div class="card"><p>“The best in town, hands down. Worth every penny.”</p><h3 style="margin-top:12px;font-size:14px">— Priya K.</h3></div></div></section>
<div class="cta" id="contact"><h2>Ready to get started?</h2><p>Reach out today — we usually reply within the hour.</p><a class="btn" href="#">${esc(preset.cta)}</a></div>
<footer><span>© ${new Date().getFullYear()} ${name}. All rights reserved.</span><span>Concept mockup generated by J.A.R.V.I.S</span></footer>
</body></html>`;

  return { title: titleCase(subject), html };
}
