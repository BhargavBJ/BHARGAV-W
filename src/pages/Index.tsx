import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, createTimeline, stagger } from "animejs";
import Cursor from "@/components/Cursor";
import { useRepos } from "@/hooks/use-repos";
import { createDust } from "@/scene/dust";
import { calm, reveal } from "@/scene/motion";
import { createStage, type Pose, type Stage } from "@/scene/stage";
import About from "@/sections/About";
import Contact from "@/sections/Contact";
import Projects from "@/sections/Projects";
import Skills from "@/sections/Skills";
import { LINKS } from "@/sections/links";

const SECTIONS = ["about", "projects", "skills", "contact"] as const;
type Section = (typeof SECTIONS)[number];
type Theme = "light" | "dark";

const TITLES: Record<Section, string> = { about: "About", projects: "Projects", skills: "Skills", contact: "Contact" };
const NAME = "Bhargav B J";
const INKED = ".label, .name span, .tagline, .social a, .home-link, .bar nav a, .pill, .panel h2, .panel .prose > *, .panel .credits > li, .panel form > *";

const fromHash = () => SECTIONS.find((name) => `#${name}` === location.hash) ?? null;
const currentTheme = () => document.documentElement.dataset.theme as Theme;

/** Where the sphere sits: the middle at home, the side (or a corner on phones) while reading. */
function place(section: Section | null) {
  const w = innerWidth, h = innerHeight;
  if (w / h <= 0.9 || (w < 900 && w / h <= 1.2)) {
    return section
      ? { x: w * 0.86, y: h * 0.115, r: Math.min(w * 0.21, h * 0.13) }
      : { x: w / 2, y: h * 0.27, r: Math.min(w * 0.34, h * 0.165) };
  }
  return section
    ? { x: w * 0.12, y: h * 0.54, r: Math.min(h * 0.44, w * 0.26) }
    : { x: w / 2, y: h * 0.4, r: Math.min(h * 0.27, w * 0.19) };
}

const Index = () => {
  const [section, setSection] = useState<Section | null>(fromHash);
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const [flat, setFlat] = useState(false); // no WebGL: show a still picture instead
  const { repos, failed, retry } = useRepos();

  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const flakes = useRef<HTMLCanvasElement>(null);
  const rig = useRef<HTMLElement>(null);
  const stage = useRef<Stage | null>(null);
  const pose = useRef<Pose>();
  pose.current ??= { ...place(section), mix: theme === "dark" ? 1 : 0, grow: 0, open: 0, heat: 0, yaw: 0, quiet: section ? 0.45 : 1 };
  const shown = useRef(section);

  /* ---------- the stage ---------- */

  useEffect(() => {
    const made = createStage(canvas.current!, pose.current!, calm);
    stage.current = made;
    setFlat(!made);
    if (made) {
      made.onFrame = () => {
        if (!rig.current) return;
        rig.current.style.transform = `rotateY(${made.sway.x * 9}deg) rotateX(${-made.sway.y * 7}deg)`;
      };
    }
    // Text that gold has reached turns to dark ink, so it can still be read.
    const ink = setInterval(() => {
      if (!made) return;
      for (const node of document.querySelectorAll<HTMLElement>(INKED)) {
        const box = node.getBoundingClientRect();
        node.classList.toggle("gilt", made.gilded(box.left + (node.closest(".title") ? box.width : Math.min(box.width, 300)) / 2, box.top + box.height / 2));
      }
    }, 200);
    const settle = () => Object.assign(pose.current!, place(fromHash()));
    const sweep = createDust(flakes.current!, () => currentTheme() === "dark");
    addEventListener("resize", settle);
    return () => { made?.destroy(); sweep(); clearInterval(ink); removeEventListener("resize", settle); };
  }, []);

  /* ---------- opening: gold floods the broken stone, then the name ---------- */

  useLayoutEffect(() => {
    const node = root.current!;
    if (calm.matches) { pose.current!.grow = 1; return; }
    const home = !fromHash();
    const timeline = createTimeline({ defaults: { ease: "outQuint" } });
    timeline
      .add(pose.current!, { grow: [0, 1], duration: 2100, ease: "inOutQuad" }, 250)
      .add(pose.current!, { heat: [1.6, 0], open: [0.7, 0], duration: 2600, ease: "outQuad" }, 700);
    if (home) {
      timeline
        .add(node.querySelectorAll(".name span"), { opacity: [0, 1], translateY: ["0.35em", 0], duration: 1100, delay: stagger(55) }, 1100)
        .add(node.querySelectorAll(".tagline, .social"), { opacity: [0, 1], translateY: [14, 0], duration: 900, delay: stagger(120) }, 1700)
        .add(node.querySelectorAll(".label > span"), { opacity: [0, 1], translateY: [26, 0], duration: 1000, delay: stagger(90) }, 1500);
    }
    return () => { timeline.complete(); timeline.cancel(); };
  }, []);

  /* ---------- moving between sections ---------- */

  useEffect(() => {
    const follow = () => setSection(fromHash());
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && fromHash()) location.hash = ""; };
    addEventListener("hashchange", follow);
    addEventListener("keydown", escape);
    return () => { removeEventListener("hashchange", follow); removeEventListener("keydown", escape); };
  }, []);

  // Hand the keyboard to the section once it is visible; hidden elements cannot take focus.
  useEffect(() => {
    if (!section) return;
    const timer = setTimeout(() => document.querySelector<HTMLElement>(`#title-${section}`)?.focus({ preventScroll: true }), 200);
    return () => clearTimeout(timer);
  }, [section]);

  useEffect(() => {
    document.title = section ? `${TITLES[section]} · ${NAME}` : `${NAME} · Portfolio`;
    if (shown.current === section) return;
    const cameFrom = shown.current;
    shown.current = section;
    const target = place(section);
    const now = pose.current!;
    const quiet = section ? 0.45 : 1;
    if (calm.matches) { Object.assign(now, target, { quiet }); return; }

    const turn = section && cameFrom && SECTIONS.indexOf(section) < SECTIONS.indexOf(cameFrom) ? -1 : 1;
    animate(now, { ...target, quiet, duration: 1350, ease: "inOutQuart" });
    animate(now, { yaw: now.yaw + turn * 1.9, duration: 1700, ease: "inOutQuart" });
    animate(now, { open: [{ to: 1, duration: 500 }, { to: 0, duration: 1300 }], heat: [{ to: 1.2, duration: 500 }, { to: 0, duration: 1300 }], ease: "inOutSine" });

    if (section) {
      const panel = document.querySelector(`#panel-${section}`)!;
      panel.querySelector(".scroll")!.scrollTop = 0;
      reveal([panel.querySelector("h2")!, ...panel.querySelectorAll("form > *, .prose > *, .credits > li")].slice(0, 14), { delay: cameFrom ? 380 : 720 });
    } else {
      reveal(document.querySelectorAll(".label > span"), { delay: 620, gap: 60 });
    }
  }, [section]);

  /* ---------- light and dark ---------- */

  const flip = useCallback(() => {
    const next: Theme = currentTheme() === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* storage is off */ }
    setTheme(next);
    const now = pose.current!, mix = next === "dark" ? 1 : 0;
    if (calm.matches) { now.mix = mix; return; }
    animate(now, { mix, duration: 1700, ease: "inOutSine" });
    animate(now, { heat: [{ to: 1.4, duration: 600 }, { to: 0, duration: 1500 }], ease: "inOutSine" });
  }, []);

  // Pointing at a title makes the cracks gape a little.
  const lean = (on: boolean) => {
    if (calm.matches) return;
    animate(pose.current!, { open: on ? 0.75 : 0, heat: on ? 0.8 : 0, duration: 700, ease: "outQuad" });
  };

  const notes: Record<Section, string> = {
    about: "Who I am",
    projects: repos ? `${repos.length} on GitHub` : "Straight from GitHub",
    skills: "What I work with",
    contact: "Say hello",
  };

  return (
    <div ref={root} className={section ? "site reading" : "site"}>
      <canvas ref={canvas} className="stage" aria-hidden="true" />
      {flat && <div className="still" aria-hidden="true" />}
      <canvas ref={flakes} className="flakes" aria-hidden="true" />

      <header className="bar">
        <a href="#" className="home-link" tabIndex={section ? 0 : -1}>← {NAME}</a>
        <nav aria-label="Sections">
          {SECTIONS.map((name) => (
            <a key={name} href={`#${name}`} aria-current={section === name ? "page" : undefined} tabIndex={section ? 0 : -1}>{TITLES[name]}</a>
          ))}
        </nav>
        <button type="button" className="pill" onClick={flip}>{theme === "dark" ? "Light" : "Dark"}</button>
      </header>

      <main>
        <section className="kitchen" ref={rig} inert={section ? "" : undefined}>
          <div className="title">
            <h1 className="name" aria-label={NAME}>
              {[...NAME].map((letter, index) => <span key={index} aria-hidden="true">{letter === " " ? "\u00a0" : letter}</span>)}
            </h1>
            <p className="tagline">AI &amp; ML Enthusiast · Project Builder · Deep Learning Explorer · ML Researcher</p>
            <p className="social">
              {LINKS.map(({ name, href }) => <a key={name} href={href} target="_blank" rel="noopener noreferrer">{name}</a>)}
            </p>
          </div>
          {/* The pointer reaches the sphere through the canvas; this gives the keyboard the same. */}
          <button type="button" className="hit" aria-label="Break the sphere open again" onClick={() => stage.current?.strike()} />
          {SECTIONS.map((name) => (
            <a key={name} href={`#${name}`} className={`label ${name}`}
              onPointerEnter={() => lean(true)} onPointerLeave={() => lean(false)}>
              <span><strong>{TITLES[name]}</strong><em>{notes[name]}</em></span>
            </a>
          ))}
        </section>

        {SECTIONS.map((name) => (
          <section key={name} id={`panel-${name}`} className={section === name ? "panel on" : "panel"}
            inert={section === name ? undefined : ""} aria-labelledby={`title-${name}`}>
            <h2 id={`title-${name}`} tabIndex={-1}>{TITLES[name]}</h2>
            <div className="scroll">
              {name === "about" && <About />}
              {name === "projects" && <Projects repos={repos} failed={failed} retry={retry} />}
              {name === "skills" && <Skills />}
              {name === "contact" && <Contact />}
            </div>
          </section>
        ))}
      </main>
      <Cursor />
    </div>
  );
};

export default Index;
