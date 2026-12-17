// SimpleTypingIndicator - shows bouncing dots while AI is processing (no bubble background)

interface SimpleTypingIndicatorProps {
  primaryColor?: string;
  isDarkMinimal?: boolean;
}

export const SimpleTypingIndicator = ({
  primaryColor = "#F58220",
  isDarkMinimal = false,
}: SimpleTypingIndicatorProps) => {
  // Use a high-contrast color: light gray on dark themes, primary on light themes.
  const dotColor = isDarkMinimal ? "#cbd5e1" : primaryColor;

  return (
    <div className="flex justify-start" aria-live="polite" aria-label="Assistant is typing">
      <div style={{ padding: "0.5rem 0.25rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <span
            style={{
              display: "inline-block",
              width: "10px",
              height: "10px",
              borderRadius: "9999px",
              backgroundColor: dotColor,
              animation: "zh-bounce 1.2s infinite ease-in-out",
              animationDelay: "0ms",
            }}
          />
          <span
            style={{
              display: "inline-block",
              width: "10px",
              height: "10px",
              borderRadius: "9999px",
              backgroundColor: dotColor,
              animation: "zh-bounce 1.2s infinite ease-in-out",
              animationDelay: "150ms",
            }}
          />
          <span
            style={{
              display: "inline-block",
              width: "10px",
              height: "10px",
              borderRadius: "9999px",
              backgroundColor: dotColor,
              animation: "zh-bounce 1.2s infinite ease-in-out",
              animationDelay: "300ms",
            }}
          />
        </div>
      </div>
      <style>{`
        @keyframes zh-bounce {
          0%, 80%, 100% { transform: translateY(0); opacity: 0.55; }
          40% { transform: translateY(-6px); opacity: 1; }
        }
      `}</style>
    </div>
  );
};
