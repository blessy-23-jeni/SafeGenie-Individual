export default function AuroraBackground() {
  return (
    <div
      aria-hidden="true"
      className="vd-aurora-canvas pointer-events-none absolute inset-0 -z-10 overflow-x-clip"
    >
      <div className="sticky top-0 h-[100dvh] w-full overflow-hidden">
        <div className="vd-aurora-layer vd-aurora-layer-peach" />
        <div className="vd-aurora-layer vd-aurora-layer-lavender" />
        <div className="vd-aurora-layer vd-aurora-layer-plum" />
        <div className="vd-aurora-layer vd-aurora-layer-cream" />
      </div>
    </div>
  );
}
