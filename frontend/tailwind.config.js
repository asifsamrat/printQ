/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontSize: {
        '2xs': ['0.75rem', { lineHeight: '1rem', letterSpacing: '0.025em' }],     // 12px
        xs: ['0.8125rem', { lineHeight: '1.25rem', letterSpacing: '0.015em' }],   // 13px
        sm: ['0.9375rem', { lineHeight: '1.375rem', letterSpacing: '-0.005em' }], // 15px
        base: ['1rem', { lineHeight: '1.5rem', letterSpacing: '-0.011em' }],       // 16px
        lg: ['1.125rem', { lineHeight: '1.625rem', letterSpacing: '-0.014em' }],  // 18px
        xl: ['1.25rem', { lineHeight: '1.75rem', letterSpacing: '-0.017em' }],    // 20px
        '2xl': ['1.5rem', { lineHeight: '2rem', letterSpacing: '-0.02em' }],       // 24px
        '3xl': ['1.875rem', { lineHeight: '2.25rem', letterSpacing: '-0.022em' }], // 30px
        '4xl': ['2.25rem', { lineHeight: '2.5rem', letterSpacing: '-0.025em' }],   // 36px
      },
      fontWeight: {
        normal: '400',
        medium: '500',
        semibold: '600',
        bold: '700',
        extrabold: '800',
        black: '900',
      },
      letterSpacing: {
        tighter: '-0.035em',
        tight: '-0.02em',
        normal: '0',
        wide: '0.025em',
        wider: '0.05em',
        widest: '0.1em',
      },
      fontFamily: {
        sans: [
          '"Source Sans 3"',
          '"Source Sans Pro"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
      },
      colors: {
        primary: {
          50: "#ecfdf5",
          100: "#d1fae5",
          500: "#10b981",
          600: "#059669",
          700: "#047857",
          900: "#064e3b",
        },
      },
    },
  },
  plugins: [],
};
