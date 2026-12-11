import Logo from "./Logo";
import HeroVideo from "./HeroVideo";

const steps = [
  {
    title: "Pick a gig",
    body: "Browse open gigs from venues. Every gig shows the offer, what we want on camera, and how long you get.",
    tag: "Free to browse",
  },
  {
    title: "Read the brief, then say yes",
    body: "Before you accept, you see exactly what the video needs: the shots, the length, the do's and the don'ts. No surprises after the meal.",
    tag: "Expectations first",
  },
  {
    title: "Show up with your code",
    body: "Accepting gives you a code. Bring it to the venue within 7 days. The waiter checks it and taps start. That tap kicks off your shoot.",
    tag: "7 days to visit",
  },
  {
    title: "Enjoy it. Film it.",
    body: "Eat, drink, laugh, and shoot to the brief. Real moments beat perfect ones every time.",
    tag: "The fun bit",
  },
  {
    title: "Submit your video",
    body: "Upload within 14 days of the waiter's tap. Our team reviews it against the brief.",
    tag: "14-day clock",
  },
  {
    title: "Approved, or not quite",
    body: "Approved: you earn a point and the venue shares your video on its Instagram. Not quite: you get a clear note and can resubmit while your clock is still running.",
    tag: "Clear notes, always",
  },
];

const marquee = [
  "Good places",
  "Good footage",
  "Terms agreed first",
  "Hosted by the venue",
  "Reviewed by real people",
  "Good company",
];

export default function Home() {
  const ticker = [...marquee, ...marquee];
  return (
    <>
      <div className="hero-stage">
      <HeroVideo />
      <div className="wrap">
        <nav className="nav" aria-label="Main">
          <Logo />
          <ul>
            <li>
              <a href="#how">How it works</a>
            </li>
            <li>
              <a href="#clock">The clock</a>
            </li>
            <li>
              <a href="#points">Points</a>
            </li>
            <li>
              <a href="#venues">For venues</a>
            </li>
          </ul>
          <a className="btn alt" href="/enter">
            Log in
          </a>
        </nav>

        <header className="hero" id="top">
          <div>
            <h1>
              Good places deserve
              <br />
              <span className="hl">good footage.</span>
            </h1>
            <p className="lede">
              OnTheHouse brings venues and the creators who film them together,
              with the brief, the terms and the deadlines agreed before anyone
              sits down. The venue hosts the meal, and any money changes hands
              at the venue, never through us.
            </p>
            <div className="cta">
              <a className="btn" href="/enter">
                Open the door
              </a>
              <a className="btn alt" href="#how">
                See how it works
              </a>
            </div>
          </div>
          <div className="ticket-stage" aria-hidden="true">
            <div className="sticker s1">free table!</div>
            <div className="ticket">
              <small>Your ticket</small>
              <strong>HOUSE-4821</strong>
              <small>Show the waiter</small>
            </div>
            <div className="sticker s2">+1</div>
          </div>
        </header>
      </div>
      </div>

      <div className="marquee" aria-hidden="true">
        <div className="track">
          {ticker.map((t, i) => (
            <span key={i}>{t}</span>
          ))}
          {ticker.map((t, i) => (
            <span key={`b${i}`}>{t}</span>
          ))}
        </div>
      </div>

      <section id="how">
        <div className="wrap">
          <p className="kicker">How it works</p>
          <h2 className="sec-title">Six steps from hungry to happy.</h2>
          <p className="sec-lede">
            Here is the whole journey, start to finish. You always know what is
            expected before you say yes.
          </p>
          <div className="steps">
            {steps.map((s, i) => (
              <article className="step" key={s.title}>
                <div className="n">{i + 1}</div>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
                <span className="tag">{s.tag}</span>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="clock" id="clock">
        <div className="wrap">
          <p className="kicker">The clock</p>
          <h2 className="sec-title">Two clocks. Both friendly.</h2>
          <p className="sec-lede">
            Nobody wants a gig hanging around forever. Here is how the time
            works, so you can plan your week.
          </p>
          <div className="lanes">
            <div className="lane">
              <h3>1. Before your visit</h3>
              <div className="bar" style={{ gridTemplateColumns: "2fr 1fr" }}>
                <div className="a">Code is live · 7 days to visit</div>
                <div className="c">Not used: code closes</div>
              </div>
              <p>
                Accept a gig and your code is good for 7 days. If life gets in
                the way, the code simply expires and the spot goes to someone
                else. No points lost.
              </p>
            </div>
            <div className="lane">
              <h3>2. After the waiter taps start</h3>
              <div className="bar" style={{ gridTemplateColumns: "1fr 5fr 2fr" }}>
                <div className="a">Shoot</div>
                <div className="b">Edit and submit · up to 14 days</div>
                <div className="c">Missed: account closed</div>
              </div>
              <p>
                Your 14 days start the moment the waiter confirms you are
                there. Submit in time and we review it. Miss the deadline and
                your account is closed, so please do not ghost the host.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section id="points">
        <div className="wrap">
          <p className="kicker">Points</p>
          <h2 className="sec-title">Do good work. Keep your seat.</h2>
          <p className="sec-lede">
            Every review moves your score. It is how we keep the best creators
            and keep venues happy.
          </p>

          <div className="points">
            <div className="pt up">
              <b>+1</b>
              <h3>Approved</h3>
              <p>Your video fits the brief and gets the green light.</p>
            </div>
            <div className="pt down">
              <b>−1</b>
              <h3>Not quite</h3>
              <p>
                It misses the brief. You get a note on exactly what to fix.
              </p>
            </div>
            <div className="pt even">
              <b>0</b>
              <h3>Fixed it</h3>
              <p>
                Rejected, then approved on the resubmit? That nets out to zero.
                Bad first take, better second take, no harm done.
              </p>
            </div>
          </div>

          <div className="meter">
            <h3>Your score</h3>
            <div className="dots" aria-hidden="true">
              {Array.from({ length: 11 }, (_, i) => {
                const v = i - 5;
                const c = v < 0 ? "d" : v === 0 ? "z" : "u";
                return <i key={v} className={c} />;
              })}
            </div>
            <div className="scale">
              <span>−5 · account closes</span>
              <span>0 · where everyone starts</span>
              <span>+5 and climbing</span>
            </div>
          </div>

          <div className="rules">
            <div className="rule">
              <em>14</em>
              <div>
                <strong>Submit within 14 days</strong>
                <span>Counted from the waiter&apos;s tap. Miss it and your account is closed.</span>
              </div>
            </div>
            <div className="rule">
              <em>−5</em>
              <div>
                <strong>Five down closes the account</strong>
                <span>We look at each case before we close anything.</span>
              </div>
            </div>
            <div className="rule">
              <em>7</em>
              <div>
                <strong>Unused codes just expire</strong>
                <span>No visit in 7 days? The code closes and no points are lost.</span>
              </div>
            </div>
            <div className="rule">
              <em>=</em>
              <div>
                <strong>Fair is fair</strong>
                <span>If a rejection is not your fault, like a venue changing the brief, it does not count against you.</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="venues" id="venues">
        <div className="wrap vgrid">
          <div>
            <p className="kicker" style={{ color: "var(--ink)" }}>
              For venues
            </p>
            <h2 className="sec-title">Fill your tables. Fill your feed.</h2>
            <ul className="vlist">
              <li>Host creators and get real, fresh videos of your place.</li>
              <li>
                We write the brief with you and review every video before you
                see it.
              </li>
              <li>
                Download approved videos and post them on your own Instagram.
              </li>
              <li>
                Open or pause gigs any month. Not ready? Your venue stays
                hidden.
              </li>
              <li>
                Your waiter taps one button to confirm a creator is in. That is
                the whole job.
              </li>
            </ul>
            <span className="soon">Venue sign-up opens soon</span>
          </div>
          <div className="vcard" aria-label="Example gig">
            <h3>Example gig</h3>
            <div className="vrow">
              <span>Offer</span>
              <b>Weekend brunch for two</b>
            </div>
            <div className="vrow">
              <span>Video</span>
              <b>30 to 45 seconds</b>
            </div>
            <div className="vrow">
              <span>Visit within</span>
              <b>7 days of accepting</b>
            </div>
            <div className="vrow">
              <span>Submit within</span>
              <b>14 days of the tap</b>
            </div>
            <div className="vrow">
              <span>Status</span>
              <b>Live</b>
            </div>
          </div>
        </div>
      </section>

      <section className="closing">
        <div className="wrap">
          <h2>Good food tastes better with a story.</h2>
          <div className="cta">
            <a className="btn" href="#how">
              Start with step one
            </a>
          </div>
        </div>
      </section>

      <footer>
        <div className="wrap foot">
          <span>© OnTheHouse</span>
          <span>Good places deserve good footage.</span>
        </div>
      </footer>
    </>
  );
}
