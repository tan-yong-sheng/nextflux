export default function Confetti(buttonRef) {
  if (!buttonRef.current) return;

  const rect = buttonRef.current.getBoundingClientRect();
  const x = (rect.left + rect.width / 2) / window.innerWidth;
  const y = (rect.top + rect.height / 2) / window.innerHeight;

  // 只在真正触发时加载 canvas-confetti
  import("canvas-confetti")
    .then(({ default: confetti }) => {
      confetti({
        angle: 90,
        particleCount: 20,
        startVelocity: 10,
        spread: 90,
        origin: { x, y },
        gravity: 2,
      });
    })
    .catch(() => {});
}
