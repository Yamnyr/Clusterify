import { Inter } from "next/font/google"; // ou ta police par défaut
import "./globals.css";
import { Providers } from "./providers"; // <-- Importe ton nouveau composant

const inter = Inter({ subsets: ["latin"] });

export const metadata = {
    title: "Spotytook",
    description: "Clustering de playlist Spotify",
};

export default function RootLayout({ children }) {
    return (
        <html lang="fr">
        <body className={inter.className}>
        {/* Enveloppe les enfants avec le Provider ici */}
        <Providers>
            {children}
        </Providers>
        </body>
        </html>
    );
}