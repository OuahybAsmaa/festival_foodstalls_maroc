from flask import Flask, request, jsonify
from flask_cors import CORS
import psycopg2

app = Flask(__name__)
CORS(app)

DB_CONFIG = {
    "host": "localhost",
    "database": "festival",
    "user": "postgres",
    "password": "ASMAA"
}

def get_connection():
    return psycopg2.connect(**DB_CONFIG)

def update_user_position(con, lat, lng):
    cur = con.cursor()
    cur.execute("DELETE FROM user_location;")
    cur.execute(
        "INSERT INTO user_location(id, geom) VALUES(1, ST_GeomFromText('POINT(%s %s)', 4326));",
        (lng, lat)
    )
    con.commit()
    cur.close()

@app.route('/api/task', methods=['POST'])
def execute_task():
    data = request.json
    task = data.get('task')
    user_lat = data.get('user_lat')
    user_lng = data.get('user_lng')
    day = data.get('day', 1)
    
    try:
        con = get_connection()
        
        if user_lat is not None and user_lng is not None:
            update_user_position(con, user_lat, user_lng)
        
        cur = con.cursor()
        result = {"type": task, "message": "", "data": None}
        user_point = f"ST_MakePoint({user_lng}, {user_lat})::geography"

        # ==================== TÂCHE 1 : Zones calmes (avec distance + tri) ====================
        if task == "1":
            cur.execute(f"""
                SELECT 
                    s.name,
                    ST_Y(ST_Centroid(s.geom)) AS lat,
                    ST_X(ST_Centroid(s.geom)) AS lng,
                    ST_Distance(s.geom::geography, {user_point})::integer AS distance_m
                FROM food_stalls s
                WHERE EXISTS (
                    SELECT 1 FROM food_areas a 
                    WHERE a.busy_label = 'low' 
                      AND ST_Intersects(s.geom, a.geom)
                )
                ORDER BY distance_m ASC;
            """)
            stalls = [
                {
                    "name": row[0],
                    "lat": row[1],
                    "lng": row[2],
                    "distance": row[3],
                    "busy_label": "low"
                } for row in cur.fetchall()
            ]
            result["message"] = f"{len(stalls)} stand(s) dans des zones calmes"
            result["data"] = {"stalls": stalls}

        # ==================== TÂCHE 2 : Stand le plus proche ====================
        elif task == "2":
            cur.execute(f"""
                SELECT name,
                       ST_Y(ST_Centroid(geom)) AS lat,
                       ST_X(ST_Centroid(geom)) AS lng,
                       ST_Distance(geom::geography, {user_point})::integer AS distance
                FROM food_stalls
                ORDER BY geom::geography <-> ST_MakePoint(%s, %s)::geography
                LIMIT 1;
            """, (user_lng, user_lat))
            row = cur.fetchone()
            if row:
                result["message"] = f"Stand le plus proche : {row[0]}"
                result["data"] = {"stalls": [{"name": row[0], "lat": row[1], "lng": row[2], "distance": row[3]}]}
        
        # ==================== TÂCHE 3 : Stand calme + proche ====================
        elif task == "3":
            cur.execute(f"""
                SELECT s.name,
                       ST_Y(ST_Centroid(s.geom)) AS lat,
                       ST_X(ST_Centroid(s.geom)) AS lng,
                       ST_Distance(s.geom::geography, {user_point})::integer AS distance
                FROM food_stalls s
                WHERE EXISTS (
                    SELECT 1 FROM food_areas a 
                    WHERE a.busy_label = 'low' AND ST_Intersects(s.geom, a.geom)
                )
                ORDER BY s.geom::geography <-> ST_MakePoint(%s, %s)::geography
                LIMIT 1;
            """, (user_lng, user_lat))
            row = cur.fetchone()
            if row:
                result["message"] = f"Stand calme le plus proche : {row[0]}"
                result["data"] = {"stalls": [{"name": row[0], "lat": row[1], "lng": row[2], "distance": row[3], "busy_label": "low"}]}

        # ==================== TÂCHE 4 : Tous les stands < 2000m ====================
        elif task == "4":
            cur.execute(f"""
                SELECT name,
                       ST_Y(ST_Centroid(geom)) AS lat,
                       ST_X(ST_Centroid(geom)) AS lng,
                       ST_Distance(geom::geography, {user_point})::integer AS distance_m
                FROM food_stalls
                WHERE ST_DWithin(geom::geography, {user_point}, 2000)
                ORDER BY distance_m ASC;
            """)
            stalls = [
                {"name": row[0], "lat": row[1], "lng": row[2], "distance": row[3]}
                for row in cur.fetchall()
            ]
            result["message"] = f"{len(stalls)} stand(s) dans un rayon de 2 km"
            result["data"] = {"stalls": stalls}

        # ==================== TÂCHE 5 : Événements < 2000m ====================
        elif task == "5":
            cur.execute(f"""
                SELECT titre, 
                       description, 
                       date::date,
                       ST_Y(ST_Centroid(geom)) AS lat,
                       ST_X(ST_Centroid(geom)) AS lng,
                       ST_Distance(geom::geography, {user_point})::integer AS distance_m
                FROM evenements
                WHERE ST_DWithin(geom::geography, {user_point}, 2000)
                ORDER BY distance_m ASC;
            """)
            events = []
            for row in cur.fetchall():
                events.append({
                    "titre": row[0],
                    "description": row[1] or "Aucune description",
                    "date": row[2].strftime("%d/%m/%Y"),
                    "lat": row[3],
                    "lng": row[4],
                    "distance": row[5]
                })
            result["message"] = f"{len(events)} événement(s) dans un rayon de 2 km"
            result["data"] = {"events": events}

        # ==================== TÂCHE 6 : Événement le plus proche ====================
        elif task == "6":
            cur.execute(f"""
                SELECT titre, 
                       description, 
                       date::date,
                       ST_Y(ST_Centroid(geom)) AS lat,
                       ST_X(ST_Centroid(geom)) AS lng,
                       ST_Distance(geom::geography, {user_point})::integer AS distance_m
                FROM evenements
                ORDER BY geom::geography <-> ST_MakePoint(%s, %s)::geography
                LIMIT 1;
            """, (user_lng, user_lat))
            row = cur.fetchone()
            if row:
                event = {
                    "titre": row[0],
                    "description": row[1] or "Aucune description",
                    "date": row[2].strftime("%d/%m/%Y"),
                    "lat": row[3],
                    "lng": row[4],
                    "distance": row[5]
                }
                result["message"] = f"Événement le plus proche : {row[0]}"
                result["data"] = {"events": [event]}
            else:
                result["message"] = "Aucun événement trouvé"
                result["data"] = {"events": []}

        cur.close()
        con.close()
        return jsonify(result)

    except Exception as e:
        return jsonify({
            "type": task,
            "message": f"Erreur serveur : {str(e)}",
            "data": None
        }), 500

@app.route('/api/health', methods=['GET'])
def health_check():
    try:
        con = get_connection()
        con.close()
        return jsonify({"status": "ok", "database": "connected"})
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

if __name__ == '__main__':
    print("\n" + "="*70)
    print(" FESTIVAL SPATIAL API - VERSION FINALE")
    print("="*70)
    print("Serveur démarré → http://localhost:5000")
    print("Toutes les tâches affichent maintenant la distance")
    print("Tâche 1 (zones calmes) triée par proximité")
    print("="*70 + "\n")
    app.run(host='0.0.0.0', port=5000, debug=True)