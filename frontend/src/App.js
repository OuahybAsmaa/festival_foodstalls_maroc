"use client"
import { useState, useEffect, useRef } from "react"
import { MapContainer, TileLayer, Marker, Popup, useMapEvents, useMap } from "react-leaflet"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import {
  MapPin,
  Music,
  Utensils,
  Navigation,
  AlertCircle,
  CheckCircle,
  Loader,
  Search,
  Sparkles,
  Zap,
} from "lucide-react"

const API_URL = "http://localhost:5000"

const parseWKBCoordinates = (wkbHex) => {
  if (!wkbHex) return null

  try {
    // Remove any whitespace
    const hex = wkbHex.toString().trim()

    console.log("[v0] Parsing WKB hex:", hex.substring(0, 50) + "...")

    // Convert hex string to bytes
    const bytes = new Uint8Array(hex.length / 2)
    for (let i = 0; i < hex.length; i += 2) {
      bytes[i / 2] = Number.parseInt(hex.substr(i, 2), 16)
    }

    const view = new DataView(bytes.buffer)

    // Read byte order (1 = little-endian, 0 = big-endian)
    const byteOrder = view.getUint8(0)
    const isLittleEndian = byteOrder === 1

    // Read geometry type
    const geomType = view.getUint32(1, isLittleEndian)
    console.log("[v0] WKB Geometry type:", geomType)

    // Type 1 = Point
    if (geomType === 1) {
      const lng = view.getFloat64(5, isLittleEndian)
      const lat = view.getFloat64(13, isLittleEndian)
      console.log("[v0] Parsed Point coordinates:", { lat, lng })
      return [lat, lng]
    }

    // Type 3 = Polygon (use centroid or first ring)
    if (geomType === 3) {
      // Skip to first ring
      const numRings = view.getUint32(5, isLittleEndian)
      if (numRings > 0) {
        const numPoints = view.getUint32(9, isLittleEndian)
        if (numPoints > 0) {
          const lng = view.getFloat64(13, isLittleEndian)
          const lat = view.getFloat64(21, isLittleEndian)
          console.log("[v0] Parsed Polygon first point:", { lat, lng })
          return [lat, lng]
        }
      }
    }

    console.log("[v0] Unsupported geometry type or no coordinates found")
    return null
  } catch (err) {
    console.error("[v0] WKB parsing error:", err)
    return null
  }
}

const createCustomIcon = (color = "red") => {
  const colorMap = {
    red: "#ef4444",
    orange: "#f97316",
    blue: "#3b82f6",
    green: "#22c55e",
  }
  return L.divIcon({
    className: "custom-marker",
    html: `
      <div style="
        width: 40px;
        height: 40px;
        background: linear-gradient(135deg, ${colorMap[color]}, ${colorMap[color]});
        border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        border: 3px solid white;
        box-shadow: 0 4px 20px rgba(239, 68, 68, 0.5);
        display: flex;
        align-items: center;
        justify-content: center;
      ">
        <div style="
          width: 12px;
          height: 12px;
          background: white;
          border-radius: 50%;
          transform: rotate(45deg);
        "></div>
      </div>
    `,
    iconSize: [40, 40],
    iconAnchor: [20, 40],
  })
}

const MOROCCO_CITIES = [
  { name: "Casablanca", lat: 33.5731, lng: -7.5898 },
  { name: "Rabat", lat: 34.0209, lng: -6.8416 },
  { name: "Marrakech", lat: 31.6295, lng: -7.9811 },
  { name: "Fès", lat: 34.0331, lng: -5.0003 },
  { name: "Tanger", lat: 35.7595, lng: -5.834 },
  { name: "Agadir", lat: 30.4278, lng: -9.5981 },
  { name: "Meknès", lat: 33.8935, lng: -5.5547 },
  { name: "Oujda", lat: 34.6867, lng: -1.9114 },
  { name: "Tétouan", lat: 35.5889, lng: -5.3626 },
  { name: "Essaouira", lat: 31.5085, lng: -9.7595 },
  { name: "Chefchaouen", lat: 35.1688, lng: -5.2636 },
  { name: "Ouarzazate", lat: 30.9335, lng: -6.937 },
]

const MapClickHandler = ({ onLocationSelect }) => {
  useMapEvents({
    click: (e) => {
      onLocationSelect({ lat: e.latlng.lat, lng: e.latlng.lng })
    },
  })
  return null
}

const ChangeView = ({ center, zoom }) => {
  const map = useMap()
  useEffect(() => {
    if (center) {
      map.flyTo(center, zoom, { duration: 1.5 })
    }
  }, [center, zoom, map])
  return null
}

const FestivalApp = () => {
  const [categoryType, setCategoryType] = useState("") // "food" ou "event"
  const [taskType, setTaskType] = useState("")
  const [userPosition, setUserPosition] = useState(null)
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [serverStatus, setServerStatus] = useState("checking")
  const [mapCenter, setMapCenter] = useState([31.7917, -7.0926])
  const [mapZoom, setMapZoom] = useState(6)
  const [searchQuery, setSearchQuery] = useState("")
  const [searchResults, setSearchResults] = useState([])
  const [showDropdown, setShowDropdown] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const searchRef = useRef(null)

  useEffect(() => {
    checkServerHealth()
  }, [])

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (searchRef.current && !searchRef.current.contains(event.target)) {
        setShowDropdown(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  const checkServerHealth = async () => {
    try {
      const response = await fetch(`${API_URL}/api/health`)
      const data = await response.json()
      setServerStatus(data.status === "ok" ? "connected" : "error")
    } catch (err) {
      setServerStatus("disconnected")
      setError("Serveur non accessible. Assurez-vous que flask_api.py est en cours d'exécution.")
    }
  }

  const handleSearch = async (query) => {
    setSearchQuery(query)
    if (query.length < 2) {
      setSearchResults([])
      setShowDropdown(false)
      return
    }

    const localResults = MOROCCO_CITIES.filter((city) => city.name.toLowerCase().includes(query.toLowerCase())).map(
      (city) => ({ ...city, source: "local" }),
    )

    setSearchResults(localResults)
    setShowDropdown(true)

    if (query.length >= 3) {
      setIsSearching(true)
      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}, Morocco&limit=5`,
        )
        const data = await response.json()
        const apiResults = data.map((item) => ({
          name: item.display_name.split(",")[0],
          fullName: item.display_name,
          lat: Number.parseFloat(item.lat),
          lng: Number.parseFloat(item.lon),
          source: "api",
        }))
        const combined = [
          ...localResults,
          ...apiResults.filter(
            (api) =>
              !localResults.some(
                (local) => Math.abs(local.lat - api.lat) < 0.01 && Math.abs(local.lng - api.lng) < 0.01,
              ),
          ),
        ]
        setSearchResults(combined)
      } catch (err) {
        console.error("Search error:", err)
      } finally {
        setIsSearching(false)
      }
    }
  }

  const selectCity = (city) => {
    setMapCenter([city.lat, city.lng])
    setMapZoom(14)
    setSearchQuery(city.name)
    setShowDropdown(false)
  }

  const handleMapClick = (position) => {
    setUserPosition(position)
  }

  const executeTask = async () => {
    if (!categoryType) {
      setError("Veuillez sélectionner une catégorie (Food ou Événement)")
      return
    }

    if (!taskType) {
      setError("Veuillez sélectionner une tâche")
      return
    }

    if (!userPosition) {
      setError("Veuillez cliquer sur la carte pour définir votre position")
      return
    }

    setLoading(true)
    setError(null)
    setResult(null)

    try {
      let taskNumber = taskType
      if (categoryType === "food") {
        taskNumber = taskType // 1, 2, 3, 4
      } else if (categoryType === "event") {
        taskNumber = taskType // 5, 6
      }

      const response = await fetch(`${API_URL}/api/task`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: taskNumber,
          user_lat: userPosition.lat,
          user_lng: userPosition.lng,
          day: 1,
        }),
      })

      if (!response.ok) {
        throw new Error(`Erreur serveur: ${response.status}`)
      }

      const data = await response.json()
      setResult(data)
    } catch (err) {
      setError(err.message || "Erreur lors de l'exécution de la tâche")
    } finally {
      setLoading(false)
    }
  }

  const getResultMarkers = () => {
  if (!result || !result.data) return []

  const markers = []

  // === STALLS (stands de nourriture) ===
  if (result.data.stalls && Array.isArray(result.data.stalls)) {
    result.data.stalls.forEach((stall, idx) => {
      if (!stall.lat || !stall.lng) return

      const distance = stall.distance !== undefined && stall.distance !== null
        ? `${stall.distance} m`
        : "Non calculée"

      markers.push({
        id: `stall-${idx}`,
        lat: stall.lat,
        lng: stall.lng,
        color: "orange",
        popup: `
          <div style="font-family: system-ui, sans-serif; padding: 4px;">
            <strong style="font-size: 15px; color: #c2410c;">${stall.name || "Stand sans nom"}</strong>
            <br><br>
            <span style="color: #ea580c; font-size: 13px;">Stand de restauration</span>
            <br><br>
            <strong style="color: #16a34a;">Distance :</strong> 
            <span style="color: #166534;">${distance}</span>
            ${stall.busy_label ? `<br><em style="color: #0891b2;">→ Zone calme</em>` : ""}
          </div>
        `
      })
    })
  }

  // === EVENTS (événements) ===
  if (result.data.events && Array.isArray(result.data.events)) {
    result.data.events.forEach((event, idx) => {
      if (!event.lat || !event.lng) return

      const distance = event.distance !== undefined && event.distance !== null
        ? `${event.distance} m`
        : "Non calculée"

      markers.push({
        id: `event-${idx}`,
        lat: event.lat,
        lng: event.lng,
        color: "red",
        popup: `
          <div style="font-family: system-ui, sans-serif; padding: 4px;">
            <strong style="font-size: 16px; color: #dc2626;">${event.titre || "Événement"}</strong>
            <br><br>
            <span style="color: #ef4444; font-size: 13px;">Événement musical</span>
            ${event.description && event.description !== "Aucune description" 
              ? `<br><br><em>${event.description}</em>` 
              : ""
            }
            ${event.date ? `<br><small>Date: ${event.date}</small>` : ""}
            <br><br>
            <strong style="color: #16a34a;">Distance :</strong> 
            <span style="color: #166534;">${distance}</span>
          </div>
        `
      })
    })
  }

  return markers
}




  

  return (
    <div className="app">
      <style>{`
        * {
          margin: 0;
          padding: 0;
          box-sizing: border-box;
        }

        .app {
          min-height: 100vh;
          background: linear-gradient(135deg, #fff7ed 0%, #ffffff 50%, #fef2f2 100%);
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          color: #1f2937;
        }

        .floating-orbs {
          position: fixed;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          pointer-events: none;
          overflow: hidden;
          z-index: 0;
        }

        .orb {
          position: absolute;
          border-radius: 50%;
          filter: blur(100px);
          opacity: 0.3;
          animation: float 20s ease-in-out infinite;
        }

        .orb-1 {
          width: 500px;
          height: 500px;
          background: linear-gradient(135deg, #ef4444, #f97316);
          top: -150px;
          left: -150px;
          animation-delay: 0s;
        }

        .orb-2 {
          width: 400px;
          height: 400px;
          background: linear-gradient(135deg, #fb923c, #fbbf24);
          top: 40%;
          right: -100px;
          animation-delay: -5s;
        }

        .orb-3 {
          width: 450px;
          height: 450px;
          background: linear-gradient(135deg, #f97316, #ef4444);
          bottom: -150px;
          left: 25%;
          animation-delay: -10s;
        }

        @keyframes float {
          0%, 100% { transform: translate(0, 0) scale(1); }
          25% { transform: translate(30px, -30px) scale(1.05); }
          50% { transform: translate(-20px, 20px) scale(0.95); }
          75% { transform: translate(20px, 30px) scale(1.02); }
        }

        .header {
          background: rgba(255, 255, 255, 0.9);
          backdrop-filter: blur(20px);
          border-bottom: 1px solid rgba(239, 68, 68, 0.15);
          position: relative;
          z-index: 10;
          box-shadow: 0 4px 30px rgba(239, 68, 68, 0.08);
        }

        .header-content {
          max-width: 1400px;
          margin: 0 auto;
          padding: 1.5rem 2rem;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .header-title {
          display: flex;
          align-items: center;
          gap: 1rem;
        }

        .header-title h1 {
          font-size: 1.875rem;
          font-weight: 700;
          background: linear-gradient(135deg, #ef4444, #f97316, #fb923c);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
          background-clip: text;
        }

        .header-title p {
          color: #6b7280;
          font-size: 0.875rem;
        }

        .status-badge {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.5rem 1rem;
          background: rgba(255, 255, 255, 0.8);
          border-radius: 9999px;
          border: 1px solid rgba(239, 68, 68, 0.2);
          box-shadow: 0 2px 10px rgba(239, 68, 68, 0.1);
        }

        .status-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
        }

        .status-dot.connected { background: #22c55e; box-shadow: 0 0 10px #22c55e; }
        .status-dot.disconnected { background: #ef4444; box-shadow: 0 0 10px #ef4444; }
        .status-dot.checking { background: #f59e0b; box-shadow: 0 0 10px #f59e0b; }

        .main-content {
          max-width: 1600px;
          margin: 0 auto;
          padding: 2rem;
          position: relative;
          z-index: 10;
        }

        .error-banner {
          background: rgba(254, 226, 226, 0.9);
          border: 1px solid rgba(239, 68, 68, 0.3);
          border-radius: 16px;
          padding: 1rem 1.5rem;
          margin-bottom: 1.5rem;
          display: flex;
          align-items: flex-start;
          gap: 0.75rem;
          box-shadow: 0 4px 15px rgba(239, 68, 68, 0.1);
        }

        .error-banner h4 { color: #b91c1c; font-weight: 600; }
        .error-banner p { color: #dc2626; font-size: 0.875rem; }

        .controls-container {
          display: grid;
          grid-template-columns: 1fr;
          gap: 1.5rem;
        }

        @media (min-width: 1024px) {
          .controls-container {
            grid-template-columns: 350px 1fr;
          }
        }

        .side-panel {
          background: rgba(255, 255, 255, 0.85);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(239, 68, 68, 0.12);
          border-radius: 24px;
          padding: 1.75rem;
          box-shadow: 0 10px 40px rgba(239, 68, 68, 0.08);
          height: fit-content;
        }

        .panel-title {
          font-size: 1.375rem;
          font-weight: 700;
          margin-bottom: 1.5rem;
          display: flex;
          align-items: center;
          gap: 0.75rem;
          color: #1f2937;
        }

        .section-label {
          font-size: 0.75rem;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          color: #f97316;
          margin-bottom: 0.75rem;
          display: flex;
          align-items: center;
          gap: 0.5rem;
        }

        .search-container {
          position: relative;
          margin-bottom: 1.5rem;
        }

        .search-input-wrapper {
          position: relative;
        }

        .search-input {
          width: 100%;
          padding: 0.875rem 1rem 0.875rem 2.75rem;
          background: rgba(255, 255, 255, 0.9);
          border: 2px solid rgba(239, 68, 68, 0.15);
          border-radius: 14px;
          color: #1f2937;
          font-size: 0.9rem;
          outline: none;
          transition: all 0.3s ease;
          box-shadow: 0 2px 10px rgba(239, 68, 68, 0.05);
        }

        .search-input:focus {
          border-color: #f97316;
          box-shadow: 0 0 0 4px rgba(249, 115, 22, 0.15);
        }

        .search-input::placeholder { color: #9ca3af; }

        .search-icon {
          position: absolute;
          left: 0.875rem;
          top: 50%;
          transform: translateY(-50%);
          color: #f97316;
        }

        .search-dropdown {
          position: absolute;
          top: 100%;
          left: 0;
          right: 0;
          margin-top: 0.5rem;
          background: rgba(255, 255, 255, 0.98);
          border: 1px solid rgba(239, 68, 68, 0.15);
          border-radius: 14px;
          max-height: 220px;
          overflow-y: auto;
          z-index: 50;
          box-shadow: 0 10px 40px rgba(239, 68, 68, 0.15);
        }

        .search-result-item {
          padding: 0.875rem 1rem;
          cursor: pointer;
          display: flex;
          align-items: center;
          gap: 0.75rem;
          transition: background 0.2s ease;
          color: #374151;
        }

        .search-result-item:hover {
          background: linear-gradient(135deg, rgba(254, 215, 170, 0.5), rgba(254, 202, 202, 0.5));
        }

        .map-wrapper {
          background: rgba(255, 255, 255, 0.85);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(239, 68, 68, 0.12);
          border-radius: 24px;
          padding: 1.75rem;
          box-shadow: 0 10px 40px rgba(239, 68, 68, 0.08);
        }

        .map-controls {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 1rem;
          margin-bottom: 1.5rem;
        }

        .category-button {
          padding: 1rem;
          border-radius: 14px;
          font-weight: 600;
          background: rgba(255, 255, 255, 0.8);
          border: 2px solid rgba(239, 68, 68, 0.1);
          cursor: pointer;
          transition: all 0.3s ease;
          color: #374151;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.5rem;
        }

        .category-button:hover {
          background: rgba(255, 255, 255, 1);
          border-color: rgba(249, 115, 22, 0.3);
          transform: translateY(-2px);
          box-shadow: 0 4px 15px rgba(249, 115, 22, 0.15);
        }

        .category-button.active {
          background: linear-gradient(135deg, #ef4444, #f97316);
          border-color: transparent;
          color: white;
          box-shadow: 0 6px 25px rgba(239, 68, 68, 0.35);
        }

        .task-buttons {
          display: flex;
          flex-direction: column;
          gap: 0.625rem;
        }

        .task-button {
          width: 100%;
          text-align: left;
          padding: 0.875rem 1.25rem;
          background: rgba(255, 255, 255, 0.8);
          border: 2px solid rgba(239, 68, 68, 0.1);
          border-radius: 14px;
          cursor: pointer;
          transition: all 0.3s ease;
          color: #374151;
        }

        .task-button:hover {
          background: rgba(255, 255, 255, 1);
          border-color: rgba(249, 115, 22, 0.3);
          transform: translateX(6px);
          box-shadow: 0 4px 15px rgba(249, 115, 22, 0.15);
        }

        .task-button.active {
          background: linear-gradient(135deg, #f97316, #fb923c);
          border-color: transparent;
          color: white;
          box-shadow: 0 6px 25px rgba(249, 115, 22, 0.35);
        }

        .task-button h4 { font-weight: 600; font-size: 0.9rem; margin-bottom: 0.25rem; }
        .task-button p { font-size: 0.75rem; opacity: 0.75; }
        .task-button.active p { opacity: 0.9; }

        .map-container {
          height: 550px;
          border-radius: 18px;
          overflow: hidden;
          border: 2px solid rgba(239, 68, 68, 0.15);
          margin-bottom: 1.5rem;
          box-shadow: 0 4px 20px rgba(239, 68, 68, 0.1);
        }

        .map-container .leaflet-container {
          height: 100%;
          width: 100%;
          background: #fef2f2;
        }

        .coords-display {
          background: linear-gradient(135deg, rgba(254, 215, 170, 0.4), rgba(254, 202, 202, 0.4));
          border: 1px solid rgba(239, 68, 68, 0.2);
          border-radius: 14px;
          padding: 1rem;
          margin-bottom: 1.5rem;
        }

        .coords-display.empty {
          background: rgba(249, 250, 251, 0.8);
          border-color: rgba(209, 213, 219, 0.5);
        }

        .coords-display p { font-size: 0.875rem; color: #ea580c; font-weight: 500; }
        .coords-display.empty p { color: #9ca3af; font-weight: 400; }
        .coords-display span { font-family: monospace; color: #c2410c; font-weight: 600; }

        .execute-button {
          width: 100%;
          padding: 1.125rem;
          background: linear-gradient(135deg, #ef4444, #f97316);
          border: none;
          border-radius: 14px;
          color: white;
          font-weight: 700;
          font-size: 1rem;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 0.625rem;
          transition: all 0.3s ease;
          box-shadow: 0 6px 25px rgba(239, 68, 68, 0.3);
        }

        .execute-button:hover:not(:disabled) {
          transform: translateY(-3px);
          box-shadow: 0 12px 40px rgba(239, 68, 68, 0.4);
        }

        .execute-button:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .result-info {
          background: rgba(34, 197, 94, 0.1);
          border: 1px solid rgba(34, 197, 94, 0.3);
          border-radius: 12px;
          padding: 1rem;
          display: flex;
          align-items: center;
          gap: 0.75rem;
          color: #16a34a;
          font-size: 0.875rem;
        }

        .result-info h4 {
          font-weight: 600;
          color: #15803d;
        }

        .spin { animation: spin 1s linear infinite; }
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .custom-marker { background: transparent !important; border: none !important; }
        .leaflet-control-zoom { display: none; }
      `}</style>

      {/* Floating orbs background */}
      <div className="floating-orbs">
        <div className="orb orb-1"></div>
        <div className="orb orb-2"></div>
        <div className="orb orb-3"></div>
      </div>

      {/* Header */}
      <header className="header">
        <div className="header-content">
          <div className="header-title">
            <Sparkles size={32} style={{ color: "#f97316" }} />
            <div>
              <h1>Festival Spatial - Maroc</h1>
              <p>Votre guide interactif du festival</p>
            </div>
          </div>
          <div className="status-badge">
            <div className={`status-dot ${serverStatus}`}></div>
            <span style={{ fontSize: "0.875rem", color: "#374151" }}>
              {serverStatus === "connected"
                ? "Connecté"
                : serverStatus === "disconnected"
                  ? "Déconnecté"
                  : "Vérification..."}
            </span>
          </div>
        </div>
      </header>

      <main className="main-content">
        {/* Server error banner */}
        {serverStatus === "disconnected" && (
          <div className="error-banner">
            <AlertCircle size={20} style={{ color: "#dc2626", flexShrink: 0 }} />
            <div>
              <h4>Serveur non accessible</h4>
              <p>Assurez-vous que le serveur Flask est démarré avec: python flask_api.py</p>
            </div>
          </div>
        )}

        {error && (
          <div className="error-banner">
            <AlertCircle size={20} style={{ color: "#dc2626", flexShrink: 0 }} />
            <div>
              <h4>Erreur</h4>
              <p>{error}</p>
            </div>
          </div>
        )}

        <div className="controls-container">
          {/* Side Panel */}
          <div className="side-panel">
            <h2 className="panel-title">
              <Zap size={24} style={{ color: "#f97316" }} />
              Actions
            </h2>

            {/* Search */}
            <div className="section-label">
              <Search size={14} />
              Chercher une ville
            </div>
            <div className="search-container" ref={searchRef}>
              <div className="search-input-wrapper">
                <Search size={16} className="search-icon" />
                <input
                  type="text"
                  className="search-input"
                  placeholder="Casablanca, Marrakech..."
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                  onFocus={() => searchResults.length > 0 && setShowDropdown(true)}
                />
              </div>
              {showDropdown && searchResults.length > 0 && (
                <div className="search-dropdown">
                  {searchResults.map((city, idx) => (
                    <div key={idx} className="search-result-item" onClick={() => selectCity(city)}>
                      <MapPin size={16} style={{ color: "#f97316" }} />
                      <span>{city.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="section-label">
              <Utensils size={14} />
              Catégorie
            </div>
            <div className="map-controls">
              <button
                className={`category-button ${categoryType === "food" ? "active" : ""}`}
                onClick={() => {
                  setCategoryType("food")
                  setTaskType("")
                }}
              >
                <Utensils size={18} />
                Food_stalls
              </button>
              <button
                className={`category-button ${categoryType === "event" ? "active" : ""}`}
                onClick={() => {
                  setCategoryType("event")
                  setTaskType("")
                }}
              >
                <Music size={18} />
                Événement
              </button>
            </div>

            {categoryType === "food" && (
              <div>
                <div className="section-label">
                  <Utensils size={14} />
                  Stands de restauration
                </div>
                <div className="task-buttons">
                  <button
                    className={`task-button ${taskType === "1" ? "active" : ""}`}
                    onClick={() => setTaskType("1")}
                  >
                    <h4>Zones non saturées</h4>
                    <p>Trouver les zones calmes</p>
                  </button>
                  <button
                    className={`task-button ${taskType === "2" ? "active" : ""}`}
                    onClick={() => setTaskType("2")}
                  >
                    <h4>Stand le plus proche</h4>
                    <p>Distance minimale</p>
                  </button>
                  <button
                    className={`task-button ${taskType === "3" ? "active" : ""}`}
                    onClick={() => setTaskType("3")}
                  >
                    <h4>Stand proche et calme</h4>
                    <p>Meilleure option</p>
                  </button>
                  <button
                    className={`task-button ${taskType === "4" ? "active" : ""}`}
                    onClick={() => setTaskType("4")}
                  >
                    <h4>Stands dans la région</h4>
                    <p>Moins de 2000m</p>
                  </button>
                </div>
              </div>
            )}

            {categoryType === "event" && (
              <div>
                <div className="section-label">
                  <Music size={14} />
                  Événements
                </div>
                <div className="task-buttons">
                  <button
                    className={`task-button ${taskType === "5" ? "active" : ""}`}
                    onClick={() => setTaskType("5")}
                  >
                    <h4>Événements dans la région</h4>
                    <p>Moins de 2000m</p>
                  </button>
                  <button
                    className={`task-button ${taskType === "6" ? "active" : ""}`}
                    onClick={() => setTaskType("6")}
                  >
                    <h4>Événements proches</h4>
                    <p>Triés par distance</p>
                  </button>
                </div>
              </div>
            )}

            {/* Execute button */}
            <button
              className="execute-button"
              onClick={executeTask}
              disabled={loading || !categoryType || !taskType || serverStatus === "disconnected"}
              style={{ marginTop: "1.5rem" }}
            >
              {loading ? (
                <>
                  <Loader size={20} className="spin" />
                  Chargement...
                </>
              ) : (
                <>
                  <Navigation size={20} />
                  Exécuter
                </>
              )}
            </button>
          </div>

          {/* Main Map Area */}
          <div className="map-wrapper">
            <div className="section-label">
              <MapPin size={14} />
              Cliquez sur la carte pour définir votre position
            </div>

            <div className="map-container">
              <MapContainer
                center={mapCenter}
                zoom={mapZoom}
                scrollWheelZoom={true}
                style={{ height: "100%", width: "100%" }}
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <ChangeView center={mapCenter} zoom={mapZoom} />
                <MapClickHandler onLocationSelect={handleMapClick} />

                {userPosition && (
                  <Marker position={[userPosition.lat, userPosition.lng]} icon={createCustomIcon("blue")}>
                    <Popup>
                      <strong>Votre position</strong>
                      <br />
                      Lat: {userPosition.lat.toFixed(6)}
                      <br />
                      Lng: {userPosition.lng.toFixed(6)}
                    </Popup>
                  </Marker>
                )}

                {getResultMarkers().map((marker) => (
  <Marker 
    key={marker.id} 
    position={[marker.lat, marker.lng]} 
    icon={createCustomIcon(marker.color)}
  >
    <Popup>
      <div dangerouslySetInnerHTML={{ __html: marker.popup }} />
    </Popup>
  </Marker>
))}
              </MapContainer>
            </div>

            {/* Coordinates display */}
            <div className={`coords-display ${!userPosition ? "empty" : ""}`}>
              {userPosition ? (
                <>
                  <p>
                    Lat: <span>{userPosition.lat.toFixed(6)}</span>
                  </p>
                  <p>
                    Lng: <span>{userPosition.lng.toFixed(6)}</span>
                  </p>
                </>
              ) : (
                <p>Cliquez sur la carte pour sélectionner votre position</p>
              )}
            </div>

            {/* Result info */}
            {result && result.data && (
              <div className="result-info">
                <CheckCircle size={20} />
                <div>
                  <h4>
                    {result.data.stalls ? `${result.data.stalls.length} stand(s)` : ""}
                    {result.data.events ? `${result.data.events.length} événement(s)` : ""}
                  </h4>
                  <p>{result.message}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}

export default FestivalApp
