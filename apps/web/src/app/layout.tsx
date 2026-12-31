import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'ChurchCount AI — Gestão Inteligente de Frequência',
  description: 'Plataforma inteligente de contagem de pessoas, gestão de cultos, câmeras, staff e músicos com conformidade LGPD.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className={inter.className}>{children}</body>
    </html>
  );
}
