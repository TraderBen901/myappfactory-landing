import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';

// Police de secours réglée graisse par graisse dans globals.css (« Inter Fallback ») :
// le texte garde la même largeur quand Inter arrive, donc la page ne saute pas.
const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['Inter Fallback'],
});

// Police secondaire (petits libellés) : pas préchargée, pour laisser la bande passante au texte principal
const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
  preload: false,
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning className={`${inter.variable} ${mono.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
