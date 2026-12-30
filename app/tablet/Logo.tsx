import s from "./tablet.module.css";

export function Logo() {
  return (
    <div className={s.logo}>
      <svg viewBox="0 0 66 36" fill="none" stroke="#19c3c3" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 2 6 18 18 34M28 34 38 2M48 2 60 18 48 34" />
      </svg>
      LIWA
    </div>
  );
}
