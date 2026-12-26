import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — Order Food from Any AI Assistant over MCP",
  description:
    "AI-powered food ordering assistant connected to Twiggy Commerce API and Streamable HTTP MCP Server.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased selection:bg-orange-200 selection:text-orange-950">
        {children}
      </body>
    </html>
  );
}
