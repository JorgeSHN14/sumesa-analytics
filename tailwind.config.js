/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./client/index.html', './client/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sumesa: {
          navy: '#092D63',
          blue: '#123D80',
          gold: '#FFD02C',
          ice: '#EFF4FA',
          cream: '#FFF2C6',
          creamBorder: '#F4D87A',
          muted: '#53677E',
          border: '#DEDEDE',
          surface: '#F8F8F8'
        }
      },
      fontFamily: {
        sans: ['Aptos', 'Segoe UI', 'system-ui', '-apple-system', 'sans-serif']
      },
      boxShadow: {
        card: '0 2px 6px rgba(9, 45, 99, 0.08)'
      }
    }
  },
  plugins: []
};
