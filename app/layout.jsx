import '../src/styles.css';

export const metadata = {
  title: 'Signal & Allocation Lab',
  description: 'An interactive market comparison and portfolio analytics lab.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#f4f1ea',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
