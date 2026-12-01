import EdgeFade from './EdgeFade';

// Black scrim behind the floating buttons on Today, solid at the bottom
// (meeting the black tab bar) and fading to transparent at the top.
export default function BottomFade({ height, even }: { height: number; even?: boolean }) {
  return <EdgeFade edge="bottom" height={height} even={even} />;
}
