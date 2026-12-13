/**
 * Laqta brand mark: the Arabic letter lam drawn as a capture-bracket corner,
 * with the inner corner chamfered so it reads as a frame corner rather than a
 * Latin L. Two shapes on a 32 grid, currentColor, no font and no baked colour.
 */
export const LAQTA_MARK_PATH =
  "M17.6 6.1a2.9 2.9 0 0 1 2.9-2.9h1.5a2.9 2.9 0 0 1 2.9 2.9v13.4l2.2 2.6v5.3H7.1a2.9 2.9 0 0 1-2.9-2.9v-1.5a2.9 2.9 0 0 1 2.9-2.9h10.5Z";

const LaqtaMark: React.FC<{ className?: string; title?: string }> = ({ className = "", title }) => (
  <svg
    viewBox="0 0 32 32"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    role={title ? "img" : undefined}
    aria-label={title}
    aria-hidden={title ? undefined : true}
    focusable="false"
  >
    <path fill="currentColor" d={LAQTA_MARK_PATH} />
  </svg>
);

export default LaqtaMark;
