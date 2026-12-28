import { type FormEvent } from "react";
import { EMAIL, LINKS } from "@/sections/links";

const Contact = () => {
  // There is no server behind this site, so the message is handed to the visitor's own email app.
  const write = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const subject = encodeURIComponent(`Hello from ${form.get("name")}`);
    const body = encodeURIComponent(String(form.get("message")));
    location.href = `mailto:${EMAIL}?subject=${subject}&body=${body}`;
  };

  return (
    <>
      <form onSubmit={write}>
        <label className="field">Your name <input type="text" name="name" autoComplete="name" required /></label>
        <label className="field">Message <textarea name="message" rows={4} required /></label>
        <div className="actions">
          <button type="submit" className="btn main">Write the email</button>
          <span className="muted small">Opens your email app with the message filled in.</span>
        </div>
      </form>
      <ul className="credits">
        {LINKS.map(({ name, label, href }) => (
          <li key={name}>
            <div className="role"><span>{name}</span></div>
            <div className="credit"><h3><a href={href} target="_blank" rel="noopener noreferrer">{label}</a></h3></div>
          </li>
        ))}
      </ul>
    </>
  );
};

export default Contact;
