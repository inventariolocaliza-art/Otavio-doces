/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        forest: { DEFAULT: '#293B31', 50: '#EEF2EF', 100: '#D5DED8', 200: '#AEBFB4', 300: '#7F9887', 400: '#56705F', 500: '#3B5345', 600: '#2F4538', 700: '#293B31', 800: '#1F2D25', 900: '#151F19' },
        gold: { DEFAULT: '#DDB875', 50: '#FBF6EC', 100: '#F5EAD2', 200: '#EEDAB0', 300: '#E6C993', 400: '#DDB875', 500: '#C99E52', 600: '#A97F3A', 700: '#83622D' },
        cream: '#F7F5EF',
      },
      fontFamily: {
        serif: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        caps: ['Montserrat', 'Inter', 'sans-serif'],
      },
      boxShadow: { soft: '0 1px 2px rgba(41,59,49,.06), 0 4px 16px rgba(41,59,49,.06)' },
    },
  },
  plugins: [],
};
