// Shared by React and the Android system assistant's standalone HTML.
export const sendPath = "M2.5 2.5 22 12 2.5 21.5 5.5 12Z M5.5 12H15";

export function SendIcon({ size = 18 }: { size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
      <path d={sendPath} />
    </svg>
  );
}
