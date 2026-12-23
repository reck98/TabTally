/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        burgundy: {
          DEFAULT: '#810B38',
          hover: '#69082E',
          soft: '#F4E5EA',
        },
        cream: {
          DEFAULT: '#F1E2D1',
          light: '#F8F0E6',
        },
        beige: {
          DEFAULT: '#DCC3AA',
          dark: '#C4A88B',
        },
        brown: {
          DEFAULT: '#541A1A',
          muted: '#6E4A45',
        },
        ink: '#261816',
        paper: '#FFFFFF',
      },
      fontFamily: {
        display: ['"Newsreader"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
      },
      borderRadius: {
        card: '14px',
        control: '8px',
        btn: '8px',
      },
    },
  },
  plugins: [],
}
