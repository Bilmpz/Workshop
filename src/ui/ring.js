export function starPoints(cx, cy, r) {
  const points = [];
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 ? r * 0.42 : r;
    points.push([cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius]);
  }
  return points;
}

/** The twelve-star ring used as the logo, drawn in a 44×44 viewBox. */
export function ringMarkup() {
  let markup = "";
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6 - Math.PI / 2;
    const points = starPoints(22 + Math.cos(angle) * 16, 22 + Math.sin(angle) * 16, 3.4)
      .map((point) => point.map((n) => n.toFixed(2)).join(","))
      .join(" ");
    markup += `<polygon points="${points}"/>`;
  }
  return markup;
}

export function paintRings(root = document) {
  const markup = ringMarkup();
  root.querySelectorAll("svg.ring").forEach((svg) => {
    svg.innerHTML = markup;
  });
}
