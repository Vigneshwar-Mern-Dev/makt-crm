import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AutomationCRM",
  description: "CRM dashboard for customer automation workflows.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="dark" />
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var m=localStorage.getItem("crm-color-scheme");if(m==="light"||m==="dark"){document.querySelector('meta[name="color-scheme"]').setAttribute("content",m);}}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
