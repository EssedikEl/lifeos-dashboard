// js/weather.js

const WEATHER_CODES = {
  0: { icon: '☀️', desc: 'Ciel dégagé' },
  1: { icon: '🌤️', desc: 'Plutôt dégagé' },
  2: { icon: '⛅', desc: 'Partiellement nuageux' },
  3: { icon: '☁️', desc: 'Couvert' },
  45: { icon: '🌫️', desc: 'Brouillard' },
  48: { icon: '🌫️', desc: 'Brouillard givrant' },
  51: { icon: '🌦️', desc: 'Bruine légère' },
  53: { icon: '🌦️', desc: 'Bruine' },
  55: { icon: '🌦️', desc: 'Bruine dense' },
  61: { icon: '🌧️', desc: 'Pluie faible' },
  63: { icon: '🌧️', desc: 'Pluie' },
  65: { icon: '🌧️', desc: 'Pluie forte' },
  71: { icon: '🌨️', desc: 'Neige faible' },
  73: { icon: '🌨️', desc: 'Neige' },
  75: { icon: '🌨️', desc: 'Neige forte' },
  80: { icon: '🌦️', desc: 'Averses' },
  95: { icon: '⛈️', desc: 'Orage' }
};

async function fetchWeather(lat, lon, cityName) {
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true`);
    const data = await res.json();
    
    const temp = Math.round(data.current_weather.temperature);
    const code = data.current_weather.weathercode;
    const weatherInfo = WEATHER_CODES[code] || { icon: '🌡️', desc: 'Inconnu' };

    document.getElementById('weather-icon').textContent = weatherInfo.icon;
    document.getElementById('weather-temp').textContent = `${temp}°C`;
    document.getElementById('weather-desc').textContent = weatherInfo.desc;
    document.getElementById('weather-city').textContent = cityName;
    
    document.getElementById('weather-widget').style.display = 'flex';
  } catch (e) {
    console.error('Weather error:', e);
  }
}

async function initWeather() {
  const widget = document.getElementById('weather-widget');
  if (!widget) return;

  // Cache weather for 30 minutes to avoid spamming the API
  const cached = JSON.parse(localStorage.getItem('lifeos_weather_cache') || 'null');
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
    document.getElementById('weather-icon').textContent = cached.icon;
    document.getElementById('weather-temp').textContent = cached.temp;
    document.getElementById('weather-desc').textContent = cached.desc;
    document.getElementById('weather-city').textContent = cached.city;
    widget.style.display = 'flex';
    return;
  }

  if (!navigator.geolocation) {
    // Fallback to Paris if no geolocation support
    await fetchWeather(48.8566, 2.3522, "Paris, FR");
    return;
  }

  navigator.geolocation.getCurrentPosition(
    async (position) => {
      const lat = position.coords.latitude;
      const lon = position.coords.longitude;
      
      // Try to get city name using reverse geocoding (Open-Meteo doesn't have this, so we use a free BigDataCloud API)
      let city = "Ma position";
      try {
        const geoRes = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=fr`);
        const geoData = await geoRes.json();
        city = geoData.city || geoData.locality || "Ma position";
      } catch(e) {}

      await fetchWeather(lat, lon, city);
      
      // Save to cache
      localStorage.setItem('lifeos_weather_cache', JSON.stringify({
        at: Date.now(),
        icon: document.getElementById('weather-icon').textContent,
        temp: document.getElementById('weather-temp').textContent,
        desc: document.getElementById('weather-desc').textContent,
        city: city
      }));
    },
    async (error) => {
      // Fallback to Paris if user denies GPS
      await fetchWeather(48.8566, 2.3522, "Paris, FR (Default)");
    },
    { timeout: 5000 }
  );
}

// Automatically fetch weather when app loads
setTimeout(initWeather, 1000);