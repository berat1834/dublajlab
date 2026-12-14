import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      screens: {
        '3xl': '1920px',
        '4xl': '2560px',
      },
      colors: {
        ink: '#08090D',
        panel: '#111115',
        // Tek renk vermek Tailwind'in aynı adlı tonlarını siler; `bg-lime-400` gibi sınıflar
        // hiç üretilmez ve üzerindeki siyah yazı koyu zeminde kaybolur. Tonlar da tanımlanmalı.
        lime: { DEFAULT: '#B8FF4D', 300: '#CBFF7D', 400: '#B8FF4D', 500: '#A3E635', 950: '#1A2E05' },
        mint: '#22E6C3',
        'lime-dim': '#3a4a1a',
        violet: { DEFAULT: '#a78bfa', 200: '#ddd6fe', 300: '#c4b5fd', 400: '#a78bfa', 500: '#8b5cf6' },
        'violet-dim': '#2e2250',
        surface: '#18181b',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      // `border-white/8` gibi sınıflar için; listede olmayan değerler sessizce atlanır.
      opacity: { 8: '0.08' },
      boxShadow: {
        'glow-sm': '0 0 14px rgba(184, 255, 77, 0.10)',
        glow: '0 0 28px rgba(184, 255, 77, 0.12)',
        'glow-lg': '0 0 48px rgba(184, 255, 77, 0.15), 0 0 12px rgba(184, 255, 77, 0.08)',
        card: '0 4px 24px rgba(0, 0, 0, 0.25), 0 0 0 1px rgba(255, 255, 255, 0.04)',
      },
      keyframes: {
        'fade-in-up': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in-up': 'fade-in-up 0.5s ease-out both',
      },
    },
  },
  plugins: [],
} satisfies Config

