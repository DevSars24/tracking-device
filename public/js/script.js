// script.js
const socket = io();

// Initialize map with higher initial zoom for better detail
const map = L.map('map').setView([0, 0], 2);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap',
    maxZoom: 19 // Allow higher zoom levels for street-level precision
}).addTo(map);

// Add zoom control for manual zooming (enabled by default, but ensure it's visible)
map.zoomControl.setPosition('topright');

const markers = {};
let ownId = null; // Track our own socket ID for centering

// Add "Locate Me" button for manual recentering
const locateControl = L.control({ position: 'topleft' });
locateControl.onAdd = function () {
    const div = L.DomUtil.create('div', 'leaflet-control-locate leaflet-bar leaflet-control');
    div.innerHTML = '📍';
    div.style.background = 'rgba(15, 23, 42, 0.8)';
    div.style.color = '#38bdf8';
    div.style.padding = '8px';
    div.style.cursor = 'pointer';
    div.style.borderRadius = '4px';
    div.style.fontSize = '16px';
    div.style.boxShadow = '0 2px 10px rgba(0,0,0,0.3)';
    div.style.transition = 'background 0.2s';
    div.onmouseover = () => { div.style.background = 'rgba(56, 189, 248, 0.2)'; };
    div.onmouseout = () => { div.style.background = 'rgba(15, 23, 42, 0.8)'; };
    div.onclick = () => {
        if (navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const { latitude, longitude } = position.coords;
                    updateMapView(latitude, longitude, 16); // Zoom to neighborhood level
                },
                (error) => {
                    console.error('Locate error:', error);
                    alert('Could not locate: ' + error.message + '. Ensure GPS is enabled.');
                },
                { enableHighAccuracy: true, timeout: 10000 }
            );
        } else {
            alert('Geolocation not supported.');
        }
    };
    L.DomEvent.disableClickPropagation(div); // Prevent map panning on click
    return div;
};
locateControl.addTo(map);

// Function to handle successful location and update status
function handleLocation(lat, lng, accuracy = null) {
    console.log(`Sending precise location: ${lat}, ${lng} (accuracy: ${accuracy ? accuracy.toFixed(0) + 'm' : 'N/A'})`);
    socket.emit('send-location', { latitude: lat, longitude: lng });
    
    // Update GPS status badge
    const statusBadge = document.getElementById('gps-status');
    if (statusBadge) {
        statusBadge.textContent = accuracy ? `GPS Active (${accuracy.toFixed(0)}m)` : 'Location Active';
        statusBadge.style.background = 'rgba(34, 197, 94, 0.1)';
        statusBadge.style.borderColor = '#22c55e';
        statusBadge.style.color = '#22c55e';
    }
}

// Function to update map view with smooth animation (but non-blocking)
function updateMapView(lat, lng, zoom = 16) { // Default to 16 (neighborhood view)
    map.setView([lat, lng], zoom, { 
        animate: true, 
        duration: 0.5, // Shorter animation to reduce lag feel
        easeLinearity: 0.25 
    });
}

// Error handling with retries for precision
let retryCount = 0;
const maxRetries = 3;

function attemptGeolocation(useHighAccuracy = true) {
    const options = {
        enableHighAccuracy: useHighAccuracy, // High accuracy for GPS precision (true for mobile/exact; fallback to false)
        timeout: 30000, // 30s timeout to allow GPS fix
        maximumAge: 5000 // Use recent positions if <5s old for smoother updates
    };

    navigator.geolocation.getCurrentPosition( // Use getCurrentPosition first for initial precise fix
        (position) => {
            const { latitude, longitude, accuracy } = position.coords;
            handleLocation(latitude, longitude, accuracy);
            updateMapView(latitude, longitude, 16); // Neighborhood zoom for better overview
            retryCount = 0; // Reset retries on success
        },
        (error) => {
            console.error("Geolocation attempt failed:", error.message, `Code: ${error.code}`);
            handleGeolocationError(error, useHighAccuracy);
        },
        options
    );
}

function handleGeolocationError(error, wasHighAccuracy) {
    const statusBadge = document.getElementById('gps-status');
    switch (error.code) {
        case error.PERMISSION_DENIED:
            if (statusBadge) {
                statusBadge.textContent = 'Location Access Denied';
                statusBadge.style.background = 'rgba(239, 68, 68, 0.1)';
                statusBadge.style.borderColor = '#ef4444';
                statusBadge.style.color = '#ef4444';
            }
            alert("Please enable location permissions in your browser/device settings for precise tracking.");
            break;
        case error.POSITION_UNAVAILABLE:
            if (statusBadge) statusBadge.textContent = 'GPS Unavailable';
            alert("GPS signal unavailable. Ensure you're outdoors or enable GPS.");
            break;
        case error.TIMEOUT:
            retryCount++;
            if (statusBadge) statusBadge.textContent = `GPS Timeout (Retry ${retryCount}/${maxRetries})`;
            if (retryCount < maxRetries) {
                console.log(`Retrying geolocation (attempt ${retryCount + 1}) with ${wasHighAccuracy ? 'lower' : 'high'} accuracy...`);
                // Toggle accuracy on retry: high -> low, then fallback
                setTimeout(() => attemptGeolocation(!wasHighAccuracy), 2000);
            } else {
                // Final fallback: IP geolocation (city-level, ~1-10km accuracy)
                console.log("All retries failed. Falling back to IP location.");
                fetch('https://ipapi.co/json/')
                    .then(res => {
                        if (!res.ok) throw new Error('IP API failed');
                        return res.json();
                    })
                    .then(data => {
                        if (data.latitude && data.longitude) {
                            console.log("IP Fallback Location:", data.latitude, data.longitude, `(City: ${data.city})`);
                            handleLocation(data.latitude, data.longitude);
                            updateMapView(data.latitude, data.longitude, 12); // City-level zoom for IP
                            if (statusBadge) {
                                statusBadge.textContent = 'IP Location (Less Precise)';
                                statusBadge.style.background = 'rgba(251, 191, 36, 0.1)';
                                statusBadge.style.borderColor = '#fbbf24';
                                statusBadge.style.color = '#fbbf24';
                            }
                        } else {
                            alert("Could not determine location via IP. Check your internet.");
                        }
                    })
                    .catch(err => {
                        console.error("IP fallback error:", err);
                        alert("Location services failed. For precise tracking, use a mobile device with GPS outdoors.");
                    });
            }
            break;
        default:
            alert(`Unknown error: ${error.message}`);
    }
}

// Start with high accuracy attempt
if (navigator.geolocation) {
    // Initial precise position
    attemptGeolocation(true);
    
    // Continuous watch for real-time updates (every ~5-10s)
    navigator.geolocation.watchPosition(
        (position) => {
            const { latitude, longitude, accuracy } = position.coords;
            handleLocation(latitude, longitude, accuracy);
            // Only recenter if it's a significant move (>100m) to avoid jitter and over-frequent updates
            const currentCenter = map.getCenter();
            const distance = map.distance([currentCenter.lat, currentCenter.lng], [latitude, longitude]);
            if (distance > 100) {
                updateMapView(latitude, longitude, 16);
            }
        },
        (error) => {
            console.error("Watch position error:", error.message);
            handleGeolocationError(error, true);
        },
        {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 10000
        }
    );
} else {
    alert("Geolocation not supported. Use a modern browser/device.");
    // Fallback to IP immediately
    fetch('https://ipapi.co/json/').then(res => res.json()).then(data => {
        handleLocation(data.latitude, data.longitude);
        updateMapView(data.latitude, data.longitude, 12);
    });
}

// Socket events
socket.on('connect', () => {
    ownId = socket.id;
    console.log("Connected:", ownId);
});

socket.on('receive-location', (data) => {
    const { id, latitude, longitude } = data;
    
    if (markers[id]) {
        markers[id].setLatLng([latitude, longitude]);
    } else {
        markers[id] = L.marker([latitude, longitude], {
            icon: L.icon({
                iconUrl: id === ownId ? 
                    'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png' : // Green for self
                    'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png', // Blue for others
                shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
                iconSize: [25, 41],
                iconAnchor: [12, 41],
                popupAnchor: [1, -34],
                shadowSize: [41, 41]
            })
        }).addTo(map);
        // Popup with ID
        markers[id].bindPopup(`Device: ${id.substring(0, 8)}...`).openPopup();
    }

    // NO auto-setView here to avoid forcing zoom/center on every update
    // Rely on local watchPosition for own location management
    // User can use "Locate Me" button or manual zoom/pan to see neighbors
});

socket.on('user-disconnected', (id) => {
    if (markers[id]) {
        map.removeLayer(markers[id]);
        delete markers[id];
    }
});

// Initial status
const statusBadge = document.getElementById('gps-status');
if (statusBadge) statusBadge.textContent = 'Initializing GPS...';