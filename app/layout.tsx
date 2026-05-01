import "./globals.css";

export const metadata = {
  title: "thread-chat",
  description: "A focused desktop AI chat experience.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
