import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — Good Food, with a Genie Touch!",
  description:
    "Discover restaurants, explore menus, and order your favourite food through natural conversations with your AI-powered MCP food assistant.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased selection:bg-[#FFF4D9] selection:text-[#064E36]">
        {children}
      </body>
    </html>
  );
}
