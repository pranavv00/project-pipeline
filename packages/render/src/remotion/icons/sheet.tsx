import { AbsoluteFill, registerRoot, Still } from "remotion";
import { Icon, ICONS, type IconName } from "./index";

const names = Object.keys(ICONS) as IconName[];
const columns = 11;
const rows = Math.ceil(names.length / columns);

function Sheet() {
  return (
    <AbsoluteFill style={{
      display: "grid",
      gridTemplateColumns: `repeat(${columns}, 1fr)`,
      gridAutoRows: 96,
      gap: 6,
      padding: 16,
      backgroundColor: "#f4efe6",
      font: "13px Helvetica, Arial, sans-serif",
      color: "#444",
    }}>
      {names.map((name) => (
        <div key={name} style={{
          display: "flex", flexDirection: "column", gap: 6, alignItems: "center",
          justifyContent: "center", backgroundColor: "white", borderRadius: 8,
        }}>
          <Icon name={name} />
          {name}
        </div>
      ))}
    </AbsoluteFill>
  );
}

// Standalone proof entry point, outside the video compositions.
// https://www.remotion.dev/docs/still
registerRoot(() => (
  <Still id="Icons" component={Sheet} width={columns * 114 + 26} height={rows * 102 + 26} />
));
