import Link from "next/link";
import type { Metadata } from "next";
import { LEASES, LOCALITIES, SUBJECTS, localityByName, marketRent } from "@/lib/data";
import { emptySession, inr, recommend } from "@/lib/engine";
import { emptyStore } from "@/lib/store";

export const metadata: Metadata = { title: "RentSense — Approach document" };

const SITE = "https://rentsense-sigma.vercel.app";

// Back-test computed at build time: engine vs rule-based against the hidden "true" market model used to synthesise the data.
function backtest() {
  const store = emptyStore();
  return SUBJECTS.map((s) => {
    const truth = marketRent(localityByName(s.locality), s, 0);
    const ai = recommend(s, emptySession(s.id), store).finalRent;
    return { s, truth, ai, aiErr: ai / truth - 1, ruleErr: s.ruleBasedRent / truth - 1 };
  });
}

const pctS = (p: number) => (p >= 0 ? "+" : "−") + Math.abs(p * 100).toFixed(1) + "%";

export default function Approach() {
  const bt = backtest();
  const mapeAi = bt.reduce((a, b) => a + Math.abs(b.aiErr), 0) / bt.length;
  const mapeRule = bt.reduce((a, b) => a + Math.abs(b.ruleErr), 0) / bt.length;

  return (
    <main className="page-narrow doc">
      <div className="sub small">Approach document · AI-assisted rental pricing</div>
      <div className="callout live-link">
        <p>
          <b>Live prototype:</b> <a href={SITE}>{SITE.replace("https://", "")}</a> · 30-second auto-play demo: <a href={`${SITE}/price/P-103?demo=1`}>{SITE.replace("https://", "")}/price/P-103?demo=1</a> · Code:{" "}
          <a href="https://github.com/FayikMujeeb/rentsense">github.com/FayikMujeeb/rentsense</a>
        </p>
      </div>
      <h1 style={{ marginTop: 6 }}>RentSense: pricing rentals with comparables, local context and a copilot that learns</h1>
      <p className="lead">
        Today the company prices homes with a locality rate card and a handful of nearby comps. That misses what tenants actually pay for: the school down the road, a noisy main road, a flood-prone
        basement, the park next door. RentSense combines property data, past leases and external location data to pick the most relevant comparables, recommend a fair rent with a range and an
        explanation, and lets pricing analysts question and correct it in plain English. Every correction updates the price immediately and is stored as a reusable learning.
      </p>
      <div className="toc">
        {[
          ["#summary", "Summary"],
          ["#users", "Users & goals"],
          ["#journey", "User journey"],
          ["#architecture", "Architecture"],
          ["#data", "Data sources"],
          ["#method", "Pricing method"],
          ["#copilot", "Copilot"],
          ["#loop", "Feedback loop"],
          ["#prototype", "Prototype"],
          ["#results", "Back-test"],
          ["#rollout", "Metrics & rollout"],
          ["#risks", "Risks"],
        ].map(([h, l]) => (
          <a key={h} href={h}>
            {l}
          </a>
        ))}
      </div>

      <h2 id="summary">1. Summary</h2>
      <ul>
        <li>
          <b>Better comps:</b> comparables are ranked on structure (size, BHK, type, furnishing, age) <i>and</i> micro-location (school quality, road noise, street type, flood risk, parks, shops,
          metro, commute), not only distance.
        </li>
        <li>
          <b>Fair, explainable price:</b> each comp&apos;s achieved rent is adjusted to the subject home factor by factor, then blended by similarity. Analysts see the range, confidence, the
          rupee impact of every factor and exactly where the rule-based quote goes wrong.
        </li>
        <li>
          <b>Human in the loop:</b> analysts ask questions, remove or re-weight comps, adjust the price and give free-text feedback. The copilot turns that into structured changes.
        </li>
        <li>
          <b>Learning that compounds:</b> feedback that generalises becomes a scoped learning (factor importance, comp rules, premiums, locality calibration) that is auto-applied to future
          properties, traceable to its evidence, and can be switched off.
        </li>
        <li>
          <b>Prototype result:</b> on the six demo homes the engine is within <b>{(mapeAi * 100).toFixed(1)}%</b> of market rent on average vs <b>{(mapeRule * 100).toFixed(1)}%</b> for the
          rule-based method (<a href="#results">back-test</a>).
        </li>
      </ul>

      <h2 id="users">2. Users &amp; goals</h2>
      <table>
        <thead>
          <tr>
            <th>User</th>
            <th>Goal</th>
            <th>What they need from the tool</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <b>Pricing analyst</b>
            </td>
            <td>Set a rent that leases fast without leaving money on the table</td>
            <td>A defensible number, the comps behind it, quick ways to correct it, and no repeated corrections for the same local quirk</td>
          </tr>
          <tr>
            <td>
              <b>Pricing manager</b>
            </td>
            <td>Consistency and control across a large portfolio</td>
            <td>Visibility of overrides and learnings, ability to approve or roll back learnings, accuracy metrics</td>
          </tr>
          <tr>
            <td>
              <b>Leasing / revenue leadership</b>
            </td>
            <td>Occupancy and revenue per home</td>
            <td>Days-on-market, achieved vs recommended rent, adoption and override trends</td>
          </tr>
        </tbody>
      </table>

      <h2 id="journey">3. User journey</h2>
      <div className="journey">
        {[
          ["Pick from the queue", "Homes due for lease show the rule-based quote next to the AI recommendation, the gap and confidence, so analysts start with the riskiest ones."],
          ["Review the recommendation", "Price, range and confidence; a waterfall from comps-model to calibration, context and manual changes; and the rupee impact of each factor vs a typical home in the locality."],
          ["Inspect the comps", "Map plus table of comparable leases: similarity, distance, recency, achieved and adjusted rent, weight. Expand a comp to see every adjustment and why it was picked."],
          ["Ask & adjust", "Chat in plain English: “Why so high?”, “Drop the main road ones”, “C2 is overpriced by 8%”, “Schools matter a lot here”, “It was just renovated”. Toggles and buttons do the same."],
          ["Approve", "Accept or set the final rent. The gap between model and final price updates the locality calibration; learnings used are credited."],
          ["Reuse learnings", "Next time a home in that area is priced, stored rules and weights are applied automatically and shown, with evidence, on the Learnings page."],
        ].map(([h, p], i) => (
          <div className="st" key={h}>
            <div className="n">{i + 1}</div>
            <h4>{h}</h4>
            <p>{p}</p>
          </div>
        ))}
      </div>

      <h2 id="architecture">4. Solution architecture</h2>
      <figure>
        <svg viewBox="0 0 960 430" role="img" aria-label="Architecture: data sources feed a feature store; the pricing engine retrieves, scores, adjusts and blends comps; the workbench and copilot sit on top; feedback flows into a learning store that feeds the engine.">
          <defs>
            <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="#6b7484" />
            </marker>
          </defs>
          <style>{`.bx{fill:#fff;stroke:#cfd5dd;stroke-width:1.2}.hd{font:600 13px system-ui;fill:#14181f}.tx{font:12px system-ui;fill:#3d4654}.ln{stroke:#6b7484;stroke-width:1.4;fill:none;marker-end:url(#ar)}.br{fill:#e3f2ef;stroke:#127a70}.lr{fill:#fdf1dc;stroke:#a15c07}`}</style>
          {/* sources */}
          <text x="20" y="24" className="hd">Data sources</text>
          {[
            ["Property master", "size, BHK, type, amenities"],
            ["Lease history", "achieved rent, dates, DOM"],
            ["Location feeds", "schools, POIs, parks, roads"],
            ["Risk & transit", "flood maps, metro, hubs"],
            ["Market signals", "portal asks, rent index"],
          ].map(([h, t], i) => (
            <g key={h}>
              <rect x="20" y={40 + i * 74} width="190" height="58" rx="8" className="bx" />
              <text x="34" y={64 + i * 74} className="hd">{h}</text>
              <text x="34" y={83 + i * 74} className="tx">{t}</text>
              <path d={`M210 ${69 + i * 74} L262 ${69 + i * 74 > 215 ? 215 : 69 + i * 74 < 165 ? 165 : 69 + i * 74}`} className="ln" />
            </g>
          ))}
          {/* feature store */}
          <rect x="266" y="120" width="160" height="140" rx="10" className="bx" />
          <text x="282" y="146" className="hd">Feature store</text>
          <text x="282" y="168" className="tx">geocode + enrich</text>
          <text x="282" y="186" className="tx">per home &amp; per lease</text>
          <text x="282" y="204" className="tx">appeal score</text>
          <text x="282" y="222" className="tx">refreshed nightly</text>
          <path d="M426 190 L470 190" className="ln" />
          {/* engine */}
          <rect x="474" y="40" width="220" height="300" rx="10" className="bx br" />
          <text x="490" y="66" className="hd">Pricing engine</text>
          {["1 Retrieve candidates", "2 Score similarity", "3 Adjust each comp", "4 Blend + confidence", "5 Apply learnings"].map((t, i) => (
            <g key={t}>
              <rect x="490" y={84 + i * 48} width="188" height="36" rx="6" className="bx" />
              <text x="502" y={107 + i * 48} className="tx">{t}</text>
            </g>
          ))}
          <path d="M694 140 L746 140" className="ln" />
          {/* UI */}
          <rect x="750" y="40" width="190" height="200" rx="10" className="bx" />
          <text x="766" y="66" className="hd">Pricing workbench</text>
          <text x="766" y="90" className="tx">queue &amp; review</text>
          <text x="766" y="108" className="tx">map + comps table</text>
          <text x="766" y="126" className="tx">factor drivers</text>
          <rect x="766" y="146" width="158" height="78" rx="8" className="bx br" />
          <text x="780" y="170" className="hd">Copilot</text>
          <text x="780" y="190" className="tx">questions, edits,</text>
          <text x="780" y="207" className="tx">free-text feedback</text>
          {/* learning store */}
          <rect x="750" y="290" width="190" height="110" rx="10" className="bx lr" />
          <text x="766" y="316" className="hd">Learning store</text>
          <text x="766" y="338" className="tx">factor weights · comp rules</text>
          <text x="766" y="356" className="tx">premiums · calibration</text>
          <text x="766" y="374" className="tx">evidence &amp; audit log</text>
          <path d="M845 240 L845 286" className="ln" />
          <text x="853" y="268" className="tx">feedback</text>
          <path d="M750 345 L700 345 L700 300 L694 300" className="ln" />
          <text x="560" y="372" className="tx">learnings re-shape ranking,</text>
          <text x="560" y="390" className="tx">adjustments and price</text>
        </svg>
        <figcaption>The prototype implements the engine, workbench, copilot and learning store; location feeds are simulated with realistic synthetic values.</figcaption>
      </figure>

      <h2 id="data">5. Data sources</h2>
      <p>Each feature in the prototype maps to a source the company already has or can license. For Bengaluru:</p>
      <table>
        <thead>
          <tr>
            <th>Feature</th>
            <th>Production source</th>
            <th>How it&apos;s used</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Property attributes (BHK, sq ft, floor, age, furnishing, parking, amenities, type)", "Company property master / CRM; inspection checklists", "Similarity and structural adjustments"],
            ["Past leases (achieved rent, lease date, days on market, renewals)", "Company lease management system", "The comparables themselves; market-trend estimate"],
            ["Asking rents & listing velocity", "Rental portals (licensed feeds), company listing funnel (enquiries, visits)", "Market trend, demand signal, sanity checks"],
            ["School quality", "UDISE+ school directory, CBSE/ICSE board results, parent-review ratings; distance via road network", "Best school rating within 2 km"],
            ["Road noise & street type", "OpenStreetMap road class + traffic speed/volume (Google/TomTom/HERE); façade distance; optional CPCB monitoring", "Modelled dB and street category (main / arterial / residential / lane)"],
            ["Nearby shops & services", "OpenStreetMap / Google Places POIs (groceries, pharmacies, restaurants, malls)", "Count within 1 km (log scale)"],
            ["Parks & green space", "OSM leisure=park, BBMP parks list, Sentinel-2 NDVI greenery", "Parks within 1 km, nearest-park distance"],
            ["Flood risk", "KSNDMC flood-vulnerable locations, BBMP flood-prone spots, lake buffers & elevation (Bhuvan / SRTM), past complaint data", "Low / medium / high band"],
            ["Transit & commute", "BMRCL metro stations (open + under construction), major tech parks / ORR employment hubs", "Distance to metro and to nearest hub"],
            ["Neighbourhood appeal", "Composite of the above + safety (police data), walkability, review sentiment", "Explanation and similarity"],
            ["Analyst feedback", "Copilot conversations, comp edits, overrides, approvals", "Learning store (section 8)"],
          ].map(([a, b, c]) => (
            <tr key={a}>
              <td>
                <b>{a}</b>
              </td>
              <td>{b}</td>
              <td>{c}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small sub">
        Prototype data: {LEASES.length} synthetic leases across {LOCALITIES.length} localities over 18 months and 6 homes to price, generated from a hidden market model with noise so the engine
        has to infer value from comps.
      </p>

      <h2 id="method">6. Pricing method</h2>
      <ol>
        <li>
          <b>Candidate retrieval.</b> Leases within 5 km, signed in the last 18 months, ±1 bedroom. Stored comp rules (e.g. &ldquo;no main-road comps for homes on quiet lanes&rdquo;) remove
          candidates before ranking.
        </li>
        <li>
          <b>Similarity.</b> A weighted distance over 14 features — geography, BHK, size, type, furnishing, age, school, noise, street type, flood band, parks, shops, metro, recency — turned into a
          0–100% match. Factor learnings change these weights, so “schools matter more here” also changes <i>which</i> comps rank highest.
        </li>
        <li>
          <b>Adjustment.</b> Each comp&apos;s achieved rent is converted to what it would fetch if it were the subject home, using multiplicative hedonic adjustments per factor (e.g. −0.8% per
          dB above 55, +2.8% per school-rating point, −10% for high vs low flood risk) and a market-trend adjustment for lease age. In production the coefficients are estimated from lease history
          (regularised hedonic regression or gradient-boosted model with monotonic constraints and SHAP for explanations) and refreshed monthly.
        </li>
        <li>
          <b>Blend.</b> Adjusted rents are averaged with weights = similarity² × analyst weight. The spread of adjusted rents gives the range; count, similarity and spread give a 0–100 confidence.
        </li>
        <li>
          <b>Context &amp; calibration.</b> Property-specific premiums (renovation, view, water issues…) and the learned locality calibration are applied, then any manual adjustment.
        </li>
        <li>
          <b>Explanation.</b> The same adjustment functions compare the home to a typical home in its locality, giving the rupee impact of each factor and flagging the ones the rule-based method
          ignores.
        </li>
      </ol>

      <h2 id="copilot">7. Copilot: questions and natural-language feedback</h2>
      <p>
        The copilot maps a message to a typed action, applies it to the review, writes a learning when the feedback generalises, and explains the result. In the prototype this is a deterministic
        intent parser (no external AI service, so it&apos;s free, fast and predictable). In production an LLM with function calling would sit in front of the <i>same</i> typed actions: the model
        never edits a price directly, every change is a validated tool call with an audit entry.
      </p>
      <table>
        <thead>
          <tr>
            <th>Intent</th>
            <th>Example</th>
            <th>Effect</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Explain", "“Why this price?” · “How much is flood risk costing?” · “Compare with the rule-based price”", "Answer from the live recommendation"],
            ["Inspect comp", "“Tell me about C3”", "Adjustment breakdown, similarity reasons, weight"],
            ["Remove / restore comps", "“Drop C2 and C5” · “Remove the main road ones” · “Exclude leases older than 12 months” · “Add back C3”", "Price recomputed; pattern removals become comp rules"],
            ["Re-weight / correct comps", "“Trust C1 more” · “C4 is overpriced by 8%” · weight and correction controls on each comp", "Comp weight or adjusted rent changed"],
            ["Rate the price with a reason", "Too high by 4% — “the road noise is worse than it looks” · Too low by 3% — “just renovated”", "Price moves to the analyst’s number; the reason becomes a factor or premium learning, the rest is a manual adjustment"],
            ["Teach a factor", "“Schools matter a lot here” · “Road noise doesn't matter much in Whitefield”", "Factor-weight learning (locality or city-wide)"],
            ["Add context", "“It was just renovated” · “Water comes from tankers”", "Premium / discount on this home + premium rule for future listings"],
            ["Adjust / set / approve", "“Lower by 3%” · “Set price to ₹52,000” · “Approve”", "Manual adjustment; approval updates calibration"],
            ["What-if", "“What if it were fully furnished?”", "Scenario price, nothing saved"],
            ["Undo / reset", "“Undo”", "Restores the previous review state"],
          ].map(([a, b, c]) => (
            <tr key={a}>
              <td>
                <b>{a}</b>
              </td>
              <td>{b}</td>
              <td>{c}</td>
            </tr>
          ))}
        </tbody>
      </table>


      <h3>Every capability in the brief, and where it lives in the prototype</h3>
      <table>
        <thead>
          <tr>
            <th>Requirement</th>
            <th>How the analyst does it</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Recommend the most relevant comps", "Comps ranked on structure + micro-location similarity, with match / mismatch reasons per comp and a map"],
            ["Suggest a fair rent", "Price, likely range and confidence; waterfall from model → calibration → context → manual; rupee impact of each factor"],
            ["Review the recommendation", "Price card, factor drivers, micro-location profile, per-comp adjustment breakdown, review timeline"],
            ["Ask questions", "Copilot chat (“Why this price?”, “Tell me about C3”, “What if it were fully furnished?”); click any factor bar to ask about it"],
            ["Remove comparable properties", "Toggle in the table, “Remove” with a reason in the comp panel, or by chat (“drop the main road ones”)"],
            ["Adjust comparable properties", "Weight ×0.5–×3 and a ±% rent correction per comp; add comps from a ranked candidate drawer; restore excluded ones"],
            ["Feedback in natural language", "Free-text chat, plus “How does this price look?” (too low / about right / too high) with a size and a reason"],
            ["Update the recommendation", "Every action recomputes instantly, shows the before → after price, and is undoable"],
            ["Store learnings for the future", "Reasons and feedback become scoped learnings (factor weights, comp rules, premiums, calibration); scope can be set to the locality or city-wide straight from the chat; managed on the Learnings page with evidence and affected properties"],
          ].map(([a, b]) => (
            <tr key={a}>
              <td style={{ width: "32%" }}>
                <b>{a}</b>
              </td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 id="loop">8. Feedback loop and learning store</h2>
      <figure>
        <svg viewBox="0 0 960 250" role="img" aria-label="Feedback loop: capture, interpret, apply now, generalise, govern, reuse, measure outcomes, and back to capture.">
          <defs>
            <marker id="ar2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="#127a70" />
            </marker>
          </defs>
          <style>{`.b2{fill:#fff;stroke:#127a70;stroke-width:1.3}.h2t{font:600 13px system-ui;fill:#0f5c55}.t2{font:11.5px system-ui;fill:#3d4654}.l2{stroke:#127a70;stroke-width:1.5;fill:none;marker-end:url(#ar2)}`}</style>
          {[
            ["Capture", "chat, toggles,", "overrides, approvals"],
            ["Interpret", "intent + target +", "amount + scope"],
            ["Apply now", "price updates", "instantly, undoable"],
            ["Generalise", "store as scoped", "learning + evidence"],
            ["Govern", "caps, review,", "switch off, audit"],
            ["Reuse & measure", "auto-apply; track", "lease-up vs price"],
          ].map(([h, a, b], i) => (
            <g key={h}>
              <rect x={14 + i * 158} y="60" width="138" height="92" rx="10" className="b2" />
              <text x={28 + i * 158} y="88" className="h2t">{`${i + 1}. ${h}`}</text>
              <text x={28 + i * 158} y="112" className="t2">{a}</text>
              <text x={28 + i * 158} y="130" className="t2">{b}</text>
              {i < 5 && <path d={`M${152 + i * 158} 106 L${170 + i * 158} 106`} className="l2" />}
            </g>
          ))}
          <path d="M880 152 L880 200 L83 200 L83 156" className="l2" />
          <text x="330" y="222" className="t2">Outcomes (days on market, achieved rent, renewals) retrain coefficients monthly</text>
        </svg>
      </figure>
      <table>
        <thead>
          <tr>
            <th>Learning type</th>
            <th>Created when</th>
            <th>Applied how</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <b>Factor importance</b>
            </td>
            <td>“Parks matter a lot in HSR”; repeated similar comp edits</td>
            <td>Multiplies that factor&apos;s similarity weight and adjustment size for the scope (locality or city-wide), capped 0.2×–3×</td>
          </tr>
          <tr>
            <td>
              <b>Comp rules</b>
            </td>
            <td>Pattern removals (“drop main-road comps”, “older than 12 months”, “different flood band”)</td>
            <td>Excludes matching candidates before ranking; shown as “excluded by learning” and overridable per home</td>
          </tr>
          <tr>
            <td>
              <b>Premiums / discounts</b>
            </td>
            <td>Context the comps can&apos;t see (“renovated”, “tanker water”)</td>
            <td>Applied when a future listing&apos;s notes mention the keyword (production: embedding match on notes and inspection reports)</td>
          </tr>
          <tr>
            <td>
              <b>Locality calibration</b>
            </td>
            <td>Approvals that differ from the model</td>
            <td>Half the average gap, capped ±5%, nudges future recommendations in that locality</td>
          </tr>
        </tbody>
      </table>
      <div className="callout">
        <p>
          <b>Governance in production:</b> locality-scoped learnings go live immediately for the analyst&apos;s team; city-wide ones need a manager&apos;s approval. Learnings decay without fresh
          evidence, conflicting learnings are flagged, and every learning is A/B checked against outcomes (did homes priced with it lease faster at a similar rent?). The prototype shows the
          mechanics: scope, evidence, usage counts and an on/off switch.
        </p>
      </div>

      <h2 id="prototype">9. Prototype</h2>
      <p>
        The prototype is this web app: a Next.js front end and API back end, deployed on Vercel. The fastest way to see everything is the{" "}
        <Link href="/price/P-103?demo=1">30-second auto-play demo</Link>, which asks a question, removes and re-weights comps, teaches a local factor, corrects the price with a reason
        and approves it. The workbench also has a five-step guided checklist for trying each capability by hand.
      </p>
      <div className="shots">
        <Link href="/">
          <b>Pricing queue →</b>
          <span>Rule-based vs AI price, gap and confidence for every home awaiting pricing.</span>
        </Link>
        <Link href="/price/P-103">
          <b>Pricing workbench →</b>
          <span>Recommendation, map, factor drivers, comps you can edit, timeline and the copilot.</span>
        </Link>
        <Link href="/learnings">
          <b>Learnings →</b>
          <span>Stored learnings with evidence, affected properties and on/off switches; approvals; feedback log.</span>
        </Link>
      </div>

      <h3>Screenshots</h3>
      {[
        ["/screenshots/queue.png", "Pricing queue: the AI recommendation next to today’s rule-based quote for each home, with the gap and confidence."],
        ["/screenshots/workbench.png", "Workbench after the auto-play demo: guided checklist complete, price card with feedback controls, comps on the map, and the copilot conversation with the learnings it saved."],
        ["/screenshots/workbench-full.png", "Full workbench: factor drivers flagged where the rules miss them, micro-location profile, editable comparables table, review timeline and learnings in play."],
        ["/screenshots/learnings.png", "Learnings: every stored learning with its scope, evidence and the properties it affects, plus approvals and the full feedback log."],
      ].map(([src, cap]) => (
        <figure key={src}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={cap} style={{ width: "100%", height: "auto", display: "block", borderRadius: 6, border: "1px solid var(--line)" }} />
          <figcaption>{cap}</figcaption>
        </figure>
      ))}

      <h3>Two-minute demo script (by hand)</h3>
      <ol>
        <li>
          Open <Link href="/price/P-103">Flat 302, Silver Court (Indiranagar)</Link>. The rule-based quote is {inr(SUBJECTS[2].ruleBasedRent)}; the AI recommends less because the flat
          faces 100 Feet Road (75 dB). Ask “Why this price?” or click the Road noise bar.
        </li>
        <li>Type “road noise matters a lot here”. The price updates and a learning is saved for Indiranagar; use “Apply city-wide” under it to widen its scope.</li>
        <li>Click a comp row: set its weight to ×2, apply a −5% rent correction, then remove another comp with the reason “on a main road”. Use “+ Add comps” to pull one in from the candidate drawer. Try ↶ Undo.</li>
        <li>Under “How does this price look?” choose Too low, 3%, reason “just renovated”: a premium rule is saved and the price moves.</li>
        <li>Approve. The approval updates the Indiranagar calibration for future homes there.</li>
        <li>
          Open <Link href="/learnings">Learnings</Link> to see each rule with its evidence and the properties it affects; switch one off and watch the price change back on the workbench.
        </li>
      </ol>

      <h2 id="results">10. Back-test on the prototype data</h2>
      <p>
        Because the demo data is generated from a hidden market model, we can compare both methods with the &ldquo;true&rdquo; current market rent of each home (default settings, no learnings):
      </p>
      <table>
        <thead>
          <tr>
            <th>Home</th>
            <th className="r">Market rent</th>
            <th className="r">Rule-based</th>
            <th className="r">Error</th>
            <th className="r">RentSense</th>
            <th className="r">Error</th>
          </tr>
        </thead>
        <tbody>
          {bt.map((b) => (
            <tr key={b.s.id}>
              <td>
                <Link href={`/price/${b.s.id}`}>{b.s.title}</Link>
                <div className="sub small">{b.s.locality}</div>
              </td>
              <td className="r num">{inr(b.truth)}</td>
              <td className="r num">{inr(b.s.ruleBasedRent)}</td>
              <td className="r num" style={{ color: Math.abs(b.ruleErr) > 0.05 ? "var(--neg)" : undefined }}>
                {pctS(b.ruleErr)}
              </td>
              <td className="r num" style={{ fontWeight: 600 }}>
                {inr(b.ai)}
              </td>
              <td className="r num" style={{ color: Math.abs(b.aiErr) > 0.05 ? "var(--neg)" : "var(--pos)" }}>
                {pctS(b.aiErr)}
              </td>
            </tr>
          ))}
          <tr>
            <td>
              <b>Mean absolute error</b>
            </td>
            <td />
            <td />
            <td className="r num">
              <b>{(mapeRule * 100).toFixed(1)}%</b>
            </td>
            <td />
            <td className="r num">
              <b>{(mapeAi * 100).toFixed(1)}%</b>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="small sub">Synthetic data, so this demonstrates the mechanism rather than proving real-world accuracy; section 11 describes how accuracy would be measured on real leases.</p>

      <h2 id="rollout">11. Success metrics &amp; rollout</h2>
      <table>
        <thead>
          <tr>
            <th>Metric</th>
            <th>Why it matters</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Recommendation error vs achieved rent (MAPE, bias by locality)", "Core accuracy, checked on every new lease"],
            ["Days on market & first-month vacancy", "Over-pricing shows up as slow lease-up"],
            ["Revenue per home vs rule-based control group", "The business outcome"],
            ["Acceptance rate, override rate and size", "Trust and where the model is weak"],
            ["Analyst time per pricing decision", "Productivity"],
            ["Learnings created, reused, switched off", "Health of the feedback loop"],
          ].map(([a, b]) => (
            <tr key={a}>
              <td>
                <b>{a}</b>
              </td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ol>
        <li>
          <b>Shadow (4–6 weeks):</b> compute recommendations alongside today&apos;s process; measure error vs achieved rents; tune coefficients.
        </li>
        <li>
          <b>Assisted pilot (2 localities):</b> analysts use the workbench and copilot; A/B against rule-based pricing on days-on-market and rent.
        </li>
        <li>
          <b>Scale:</b> roll out city by city, move city-wide learnings behind manager approval, add an LLM front end on the same typed actions.
        </li>
      </ol>

      <h2 id="risks">12. Risks &amp; mitigations</h2>
      <table>
        <tbody>
          {[
            ["Thin or stale comps in some pockets", "Confidence score and range widen; prompt to add comps; fall back to wider radius with explicit locality adjustment"],
            ["Bad feedback becoming a bad learning", "Scopes, caps, evidence trail, manager approval for city-wide learnings, outcome-based A/B, one-click switch-off"],
            ["Location data gaps or errors", "Source-level freshness checks; show the raw feature values so analysts can spot and flag errors"],
            ["Fairness & compliance", "Price on property and place attributes only; never on tenant characteristics; audit trail of every recommendation and change"],
            ["Over-trust in the AI number", "Always show range, confidence and drivers; analyst approves every price; overrides are easy and logged"],
          ].map(([a, b]) => (
            <tr key={a}>
              <td style={{ width: "34%" }}>
                <b>{a}</b>
              </td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Prototype tech stack</h3>
      <p>
        Next.js 16 (App Router, TypeScript) for the front end and API routes; pricing engine and copilot as server-side TypeScript modules; Leaflet + OpenStreetMap tiles for the map;
        in-memory learning store mirrored in browser storage; hosted on Vercel. API: <code>POST /api/recommend</code>, <code>POST /api/chat</code>, <code>POST /api/properties</code>,{" "}
        <code>POST /api/learnings</code>.
      </p>
    </main>
  );
}
