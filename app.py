# app.py
import os
from datetime import datetime, date, timedelta
from flask import Flask, render_template, request, jsonify, redirect, url_for, session
from flask_login import LoginManager, UserMixin, login_user, logout_user, current_user, login_required
from flask_mysqldb import MySQL
from werkzeug.security import check_password_hash

# -----------------------------------------------------------------------------
# Config básica
# -----------------------------------------------------------------------------
app = Flask(__name__, template_folder="templates", static_folder="static")
app.secret_key = os.environ.get("SECRET_KEY", "dev-secret-key")

# MySQL (ajusta a tu entorno)
app.config["MYSQL_HOST"] = os.environ.get("MYSQL_HOST", "localhost")
app.config["MYSQL_USER"] = os.environ.get("MYSQL_USER", "root")
app.config["MYSQL_PASSWORD"] = os.environ.get("MYSQL_PASSWORD", "")
app.config["MYSQL_DB"] = os.environ.get("MYSQL_DB", "inmobiliaria")
app.config["MYSQL_CURSORCLASS"] = "Cursor"

mysql = MySQL(app)

# Sesión: absoluta 2h, inactividad 30m
ABSOLUTE_TIMEOUT = timedelta(hours=2)
IDLE_TIMEOUT = timedelta(minutes=30)
app.permanent_session_lifetime = ABSOLUTE_TIMEOUT

# -----------------------------------------------------------------------------
# Login manager
# -----------------------------------------------------------------------------
login_manager = LoginManager(app)
login_manager.login_view = "login"

class User(UserMixin):
    def __init__(self, id, email, nombre, rol):
        self.id = id
        self.email = email
        self.nombre = nombre
        self.rol = rol

    @property
    def is_admin(self):
        return str(self.rol or "").lower() in ("admin",)

    @property
    def is_encargado(self):
        return str(self.rol or "").lower() in ("encargado", "admin")

@login_manager.user_loader
def load_user(user_id):
    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT id_usuario, email, nombre, rol FROM usuarios WHERE id_usuario=%s", [user_id])
        r = cur.fetchone()
        if not r:
            return None
        return User(id=r[0], email=r[1], nombre=r[2], rol=r[3])
    finally:
        cur.close()

# -----------------------------------------------------------------------------
# Middlewares de sesión (inactividad y absoluta)
# -----------------------------------------------------------------------------
@app.before_request
def _session_guard():
    # Permitir login y estáticos sin autenticación
    if request.path == "/login" or request.path.startswith("/static"):
        return

    if current_user.is_authenticated:
        now = datetime.utcnow()
        if "login_time" not in session:
            session["login_time"] = now.isoformat()
        if "last_seen" not in session:
            session["last_seen"] = now.isoformat()

        login_time = datetime.fromisoformat(session["login_time"])
        last_seen = datetime.fromisoformat(session["last_seen"])

        # Tiempo absoluto
        if now - login_time > ABSOLUTE_TIMEOUT:
            logout_user(); session.clear()
            if request.path.startswith("/api/"):
                return jsonify({"auth": False, "reason": "absolute_timeout"}), 401
            return redirect(url_for("login"))

        # Inactividad
        if now - last_seen > IDLE_TIMEOUT:
            logout_user(); session.clear()
            if request.path.startswith("/api/"):
                return jsonify({"auth": False, "reason": "idle_timeout"}), 401
            return redirect(url_for("login"))

        # Renovación rolling
        session["last_seen"] = now.isoformat()
        session.permanent = True
    else:
        if request.path.startswith("/api/"):
            return jsonify({"auth": False}), 401

# -----------------------------------------------------------------------------
# Helpers SQL y fecha
# -----------------------------------------------------------------------------
def try_select_column(cur, sql_try, sql_fallback, params=None):
    """Ejecuta sql_try, y si falla por columna inexistente, usa fallback."""
    try:
        cur.execute(sql_try, params or [])
    except Exception:
        cur = mysql.connection.cursor()
        cur.execute(sql_fallback, params or [])
    return cur

# Subconsulta estable: último contrato por habitación (compatible MySQL 5.7/8)
SQL_JOIN_ULTIMO = """
LEFT JOIN (
  SELECT c1.*
  FROM contratos c1
  JOIN (
    SELECT id_habitacion, MAX(fecha_inicio) AS max_ini
    FROM contratos
    GROUP BY id_habitacion
  ) u ON u.id_habitacion = c1.id_habitacion AND u.max_ini = c1.fecha_inicio
  JOIN (
    SELECT id_habitacion, fecha_inicio, MAX(id_contrato) AS max_id
    FROM contratos
    GROUP BY id_habitacion, fecha_inicio
  ) m ON m.id_habitacion = c1.id_habitacion
     AND m.fecha_inicio   = c1.fecha_inicio
     AND m.max_id         = c1.id_contrato
) c ON c.id_habitacion = h.id_habitacion
"""

# Helper súper tolerante de fechas (date/datetime/str)
def _to_date(value):
    if value is None:
        return None
    if isinstance(value, date):
        try:
            return value.date()  # por si es datetime
        except Exception:
            return value
    s = str(value).strip()
    # ISO / comunes
    for fmt in ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S",
                "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%Y.%m.%d"):
        try:
            return datetime.strptime(s[:len(fmt)], fmt).date()
        except Exception:
            pass
    # Último intento: primeros 10 chars YYYY-MM-DD
    try:
        return datetime.strptime(s[:10], "%Y-%m-%d").date()
    except Exception:
        return None

# -----------------------------------------------------------------------------
# Rutas HTML
# -----------------------------------------------------------------------------
@app.route("/")
@login_required
def inicio():
    return render_template("inicio.html")

@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "GET":
        if current_user.is_authenticated:
            return redirect(url_for("inicio"))
        return render_template("login.html")

    email = (request.form.get("email") or "").strip().lower()
    password = (request.form.get("password") or "").strip()

    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT id_usuario, email, nombre, rol, password_hash FROM usuarios WHERE email=%s", [email])
        r = cur.fetchone()
        if not r:
            return render_template("login.html", error="Usuario o contraseña incorrectos")
        uid, em, nombre, rol, pwhash = r[0], r[1], r[2], r[3], r[4]

        ok = False
        if pwhash:
            try:
                ok = check_password_hash(pwhash, password)
            except Exception:
                ok = (pwhash == password)
        else:
            ok = (password == "1234")  # fallback local

        if not ok:
            return render_template("login.html", error="Usuario o contraseña incorrectos")

        user = User(id=uid, email=em, nombre=nombre, rol=rol)
        login_user(user, remember=True, duration=ABSOLUTE_TIMEOUT)
        now = datetime.utcnow()
        session["login_time"] = now.isoformat()
        session["last_seen"] = now.isoformat()
        session.permanent = True

        next_url = request.args.get("next") or url_for("inicio")
        return redirect(next_url)
    finally:
        cur.close()

@app.route("/logout", methods=["GET"])
def logout_view():
    logout_user()
    session.clear()
    return redirect(url_for("login"))

# -----------------------------------------------------------------------------
# API: sesión y resumen
# -----------------------------------------------------------------------------
@app.route("/api/me")
@login_required
def api_me():
    u = current_user
    return jsonify({
        "auth": True,
        "user": {"id": int(u.id), "email": u.email, "nombre": u.nombre, "rol": u.rol}
    })

@app.route("/api/logout", methods=["POST"])
@login_required
def api_logout():
    logout_user()
    session.clear()
    return jsonify({"ok": True})

@app.route("/api/resumen")
@login_required
def api_resumen():
    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT COUNT(*) FROM habitaciones")
        total = cur.fetchone()[0]
        # ocupadas por estado o por contrato vigente
        cur.execute("""
            SELECT COUNT(*) FROM habitaciones h
            LEFT JOIN (
              SELECT id_habitacion
              FROM contratos
              WHERE fecha_fin IS NULL OR fecha_fin >= CURDATE()
              GROUP BY id_habitacion
            ) cx ON cx.id_habitacion = h.id_habitacion
            WHERE LOWER(COALESCE(h.estado,''))='ocupada' OR cx.id_habitacion IS NOT NULL
        """)
        ocupadas = cur.fetchone()[0]
        return jsonify({"total": int(total), "ocupadas": int(ocupadas)})
    finally:
        cur.close()

# -----------------------------------------------------------------------------
# API: pisos y habitaciones
# -----------------------------------------------------------------------------
@app.route("/api/pisos")
@login_required
def api_pisos():
    cur = mysql.connection.cursor()
    try:
        try:
            cur.execute("SELECT id_piso, direccion, ciudad FROM pisos ORDER BY id_piso")
        except Exception:
            cur = mysql.connection.cursor()
            cur.execute("SELECT id_piso, NULL AS direccion, NULL AS ciudad FROM pisos ORDER BY id_piso")
        rows = cur.fetchall()
        out = [{"id": int(r[0]), "direccion": r[1], "ciudad": r[2]} for r in rows]
        return jsonify(out)
    finally:
        cur.close()

@app.route("/api/piso/<int:id_piso>/habitaciones")
@login_required
def api_habitaciones_de_piso(id_piso):
    cur = mysql.connection.cursor()
    sql_try = f"""
        SELECT
          h.id_habitacion,
          h.numero,
          h.bano,
          h.estado,
          CASE WHEN c.id_contrato IS NOT NULL AND (c.fecha_fin IS NULL OR c.fecha_fin >= CURDATE()) THEN 1 ELSE 0 END AS contrato_activo,
          CASE WHEN c.id_contrato IS NOT NULL AND (c.fecha_fin IS NOT NULL AND c.fecha_fin <  CURDATE()) THEN 1 ELSE 0 END AS caducado,
          c.fecha_fin AS contrato_ultimo_fin
        FROM habitaciones h
        {SQL_JOIN_ULTIMO}
        WHERE h.id_piso = %s
        ORDER BY COALESCE(h.numero, h.id_habitacion)
    """
    sql_fallback = f"""
        SELECT
          h.id_habitacion,
          NULL AS numero,
          NULL AS bano,
          h.estado,
          CASE WHEN c.id_contrato IS NOT NULL AND (c.fecha_fin IS NULL OR c.fecha_fin >= CURDATE()) THEN 1 ELSE 0 END AS contrato_activo,
          CASE WHEN c.id_contrato IS NOT NULL AND (c.fecha_fin IS NOT NULL AND c.fecha_fin <  CURDATE()) THEN 1 ELSE 0 END AS caducado,
          c.fecha_fin AS contrato_ultimo_fin
        FROM habitaciones h
        {SQL_JOIN_ULTIMO}
        WHERE h.id_piso = %s
        ORDER BY h.id_habitacion
    """
    try:
        cur = try_select_column(cur, sql_try, sql_fallback, [id_piso])
        rows = cur.fetchall()
        out = []
        for r in rows:
            id_hab = int(r[0])
            numero = r[1] if r[1] is not None else str(id_hab)
            bano   = r[2] if r[2] is not None else ""
            estado = (r[3] or "libre")
            contrato_activo = bool(r[4])
            caducado        = bool(r[5])
            fin = r[6].strftime("%Y-%m-%d") if r[6] else None
            out.append({
                "id": id_hab,
                "numero": numero,
                "bano": bano,
                "estado": estado,
                "contrato_activo": contrato_activo,
                "caducado": caducado,
                "contrato_ultimo_fin": fin,
            })
        return jsonify(out)
    finally:
        cur.close()

# -----------------------------------------------------------------------------
# API: inquilino / contratos
# -----------------------------------------------------------------------------
@app.route("/api/habitacion/<int:id_habitacion>/inquilino")
@login_required
def api_inquilino_de_habitacion(id_habitacion):
    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT id_piso, COALESCE(LOWER(estado), '') FROM habitaciones WHERE id_habitacion=%s", [id_habitacion])
        row_h = cur.fetchone()
        if not row_h:
            return jsonify({"existe": False}), 404
        id_piso, estado_h = row_h[0], (row_h[1] or "")

        cur.execute("""
            SELECT c.id_contrato, c.fecha_inicio, c.fecha_fin,
                   i.nombre, i.apellido
            FROM contratos c
            LEFT JOIN inquilinos i ON i.id_inquilino = c.id_inquilino
            WHERE c.id_habitacion=%s
            ORDER BY c.fecha_inicio DESC, c.id_contrato DESC
            LIMIT 1
        """, [id_habitacion])
        c = cur.fetchone()

        idc = f_ini = f_fin = None
        nom = ape = None
        contrato_activo = contrato_caducado = False

        if c:
            idc, f_ini, f_fin, nom, ape = c
            hoy = date.today()
            if (f_fin is None) or (f_fin >= hoy):
                contrato_activo = True
            else:
                contrato_caducado = True

        existe = (estado_h == "ocupada") or contrato_activo or contrato_caducado

        return jsonify({
            "existe": bool(existe),
            "id_piso": id_piso,
            "id_contrato": idc,
            "fecha_inicio": f_ini.isoformat() if f_ini else None,
            "fecha_fin": f_fin.isoformat() if f_fin else None,
            "nombre": nom, "apellido": ape,
            "documento": None
        })
    finally:
        cur.close()

@app.route("/api/habitacion/<int:id_habitacion>/contratos")
@login_required
def api_contratos_de_habitacion(id_habitacion):
    cur = mysql.connection.cursor()
    try:
        sql_try = """
            SELECT c.id_contrato, c.fecha_inicio, c.fecha_fin,
                   (c.fecha_fin IS NULL OR c.fecha_fin >= CURDATE()) AS activo,
                   i.id_inquilino, i.nombre, i.apellido, i.telefono, i.documento
            FROM contratos c
            LEFT JOIN inquilinos i ON i.id_inquilino = c.id_inquilino
            WHERE c.id_habitacion=%s
            ORDER BY c.fecha_inicio DESC, c.id_contrato DESC
        """
        sql_fallback = """
            SELECT c.id_contrato, c.fecha_inicio, c.fecha_fin,
                   (c.fecha_fin IS NULL OR c.fecha_fin >= CURDATE()) AS activo,
                   i.id_inquilino, i.nombre, i.apellido, i.telefono, NULL AS documento
            FROM contratos c
            LEFT JOIN inquilinos i ON i.id_inquilino = c.id_inquilino
            WHERE c.id_habitacion=%s
            ORDER BY c.fecha_inicio DESC, c.id_contrato DESC
        """
        cur = try_select_column(cur, sql_try, sql_fallback, [id_habitacion])
        rows = cur.fetchall()
        out = []
        for r in rows:
            out.append({
                "id_contrato": int(r[0]),
                "fecha_inicio": r[1].strftime("%Y-%m-%d") if r[1] else None,
                "fecha_fin": r[2].strftime("%Y-%m-%d") if r[2] else None,
                "activo": bool(r[3]),
                "inquilino": {
                    "id_inquilino": r[4],
                    "nombre": r[5],
                    "apellido": r[6],
                    "telefono": r[7],
                    "documento": r[8]
                }
            })
        return jsonify(out)
    finally:
        cur.close()

@app.route("/api/inquilinos/buscar/<documento>")
@login_required
def api_buscar_inquilino(documento):
    cur = mysql.connection.cursor()
    try:
        try:
            cur.execute("SELECT id_inquilino, nombre, apellido, telefono, documento FROM inquilinos WHERE UPPER(documento)=UPPER(%s) LIMIT 1", [documento])
        except Exception:
            return jsonify({"encontrado": False})
        r = cur.fetchone()
        if not r:
            return jsonify({"encontrado": False})
        return jsonify({
            "encontrado": True,
            "id_inquilino": r[0],
            "nombre": r[1],
            "apellido": r[2],
            "telefono": r[3],
            "documento": r[4]
        })
    finally:
        cur.close()

@app.route("/api/contratos", methods=["POST"])
@login_required
def api_crear_contrato():
    data = request.get_json(force=True, silent=True) or {}
    required = ("id_habitacion", "documento", "nombre", "apellidos", "fecha_inicio")
    if not all(data.get(k) for k in required):
        return jsonify({"success": False, "error": "missing_fields"}), 400

    id_hab = int(data["id_habitacion"])
    fecha_inicio = data["fecha_inicio"]
    fecha_fin = data.get("fecha_fin")

    cur = mysql.connection.cursor()
    try:
        cur.execute("""
            SELECT COUNT(*) FROM contratos
            WHERE id_habitacion=%s AND (fecha_fin IS NULL OR fecha_fin >= CURDATE())
        """, [id_hab])
        if cur.fetchone()[0] > 0:
            return jsonify({"success": False, "error": "habitacion_ocupada"}), 409

        id_inq = None
        try:
            cur.execute("SELECT id_inquilino FROM inquilinos WHERE UPPER(documento)=UPPER(%s)", [data["documento"]])
            r = cur.fetchone()
            if r:
                id_inq = r[0]
            else:
                cur.execute(
                    "INSERT INTO inquilinos (nombre, apellido, telefono, documento) VALUES (%s,%s,%s,%s)",
                    [data["nombre"], data["apellidos"], data.get("telefono"), data["documento"].upper()]
                )
                mysql.connection.commit()
                id_inq = cur.lastrowid
        except Exception:
            cur.execute(
                "INSERT INTO inquilinos (nombre, apellido, telefono) VALUES (%s,%s,%s)",
                [data["nombre"], data["apellidos"], data.get("telefono")]
            )
            mysql.connection.commit()
            id_inq = cur.lastrowid

        cur.execute(
            "INSERT INTO contratos (id_habitacion, id_inquilino, fecha_inicio, fecha_fin) VALUES (%s,%s,%s,%s)",
            [id_hab, id_inq, fecha_inicio, fecha_fin]
        )
        try:
            cur.execute("UPDATE habitaciones SET estado='ocupada' WHERE id_habitacion=%s", [id_hab])
        except Exception:
            pass

        mysql.connection.commit()
        return jsonify({"success": True})
    except Exception:
        mysql.connection.rollback()
        return jsonify({"success": False, "error": "database_error"}), 500
    finally:
        cur.close()

@app.route("/api/contratos/<int:id_contrato>/prorrogar", methods=["PUT"])
@login_required
def api_prorrogar_contrato(id_contrato):
    data = request.get_json(force=True, silent=True) or {}
    fecha_fin = (data.get("fecha_fin") or "").strip()
    if not fecha_fin:
        return jsonify({"success": False, "error": "missing_fecha_fin"}), 400

    try:
        nv = datetime.strptime(fecha_fin, "%Y-%m-%d").date()
    except Exception:
        return jsonify({"success": False, "error": "bad_format"}), 400
    if nv < date.today():
        return jsonify({"success": False, "error": "fecha_pasada"}), 400

    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT fecha_fin FROM contratos WHERE id_contrato=%s", [id_contrato])
        r = cur.fetchone()
        if not r:
            return jsonify({"success": False, "error": "contrato_not_found"}), 404
        actual = r[0]
        if actual and nv < actual:
            return jsonify({"success": False, "error": "fecha_menor_que_actual"}), 400

        cur.execute("UPDATE contratos SET fecha_fin=%s WHERE id_contrato=%s", [fecha_fin, id_contrato])
        mysql.connection.commit()
        return jsonify({"success": True})
    except Exception:
        mysql.connection.rollback()
        return jsonify({"success": False, "error": "database_error"}), 500
    finally:
        cur.close()

@app.route("/api/contratos/<int:id_contrato>/finalizar", methods=["PUT"])
@login_required
def api_finalizar_contrato(id_contrato):
    data = request.get_json(force=True, silent=True) or {}
    fecha_fin = data.get("fecha_fin") or date.today().strftime("%Y-%m-%d")

    cur = mysql.connection.cursor()
    try:
        cur.execute("UPDATE contratos SET fecha_fin=%s WHERE id_contrato=%s", [fecha_fin, id_contrato])

        cur.execute("SELECT id_habitacion FROM contratos WHERE id_contrato=%s", [id_contrato])
        r = cur.fetchone()
        if r:
            id_hab = r[0]
            cur.execute("""
                SELECT COUNT(*) FROM contratos
                WHERE id_habitacion=%s AND (fecha_fin IS NULL OR fecha_fin >= CURDATE())
            """, [id_hab])
            if cur.fetchone()[0] == 0:
                try:
                    cur.execute("UPDATE habitaciones SET estado='libre' WHERE id_habitacion=%s", [id_hab])
                except Exception:
                    pass

        mysql.connection.commit()
        return jsonify({"success": True})
    except Exception:
        mysql.connection.rollback()
        return jsonify({"success": False, "error": "database_error"}), 500
    finally:
        cur.close()

# -----------------------------------------------------------------------------
# API: próximos y caducados (sin JOINs frágiles)
# -----------------------------------------------------------------------------
@app.route("/api/contratos/proximos")
@login_required
def api_contratos_proximos():
    dias = int(request.args.get("dias", 30))
    hoy = date.today()

    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT id_habitacion, id_piso FROM habitaciones")
        habitaciones = cur.fetchall()

        out = []
        for id_hab, id_piso in habitaciones:
            ccur = mysql.connection.cursor()
            ccur.execute("""
                SELECT id_contrato, fecha_inicio, fecha_fin
                FROM contratos
                WHERE id_habitacion=%s
                ORDER BY (fecha_inicio IS NULL), fecha_inicio DESC, id_contrato DESC
                LIMIT 1
            """, [id_hab])
            row = ccur.fetchone()
            ccur.close()
            if not row:
                continue

            idc, _, ffin_raw = row
            ffin = _to_date(ffin_raw)
            if ffin is None:
                continue

            dias_rest = (ffin - hoy).days
            if 0 <= dias_rest <= dias:
                out.append({
                    "id_habitacion": int(id_hab),
                    "id_piso": int(id_piso) if id_piso is not None else None,
                    "numero": None,
                    "direccion": None,
                    "id_contrato": int(idc),
                    "fecha_fin": ffin.strftime("%Y-%m-%d"),
                    "dias_restantes": dias_rest
                })

        out.sort(key=lambda x: x["fecha_fin"])
        return jsonify(out)
    except Exception as e:
        app.logger.exception("Error en /api/contratos/proximos: %s", e)
        return jsonify([])
    finally:
        cur.close()

@app.route("/api/contratos/caducados")
@login_required
def api_contratos_caducados():
    hoy = date.today()

    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT id_habitacion, id_piso, COALESCE(LOWER(estado), '') FROM habitaciones")
        habitaciones = cur.fetchall()

        out = []
        for id_hab, id_piso, estado_tabla in habitaciones:
            ccur = mysql.connection.cursor()
            ccur.execute("""
                SELECT id_contrato, fecha_inicio, fecha_fin
                FROM contratos
                WHERE id_habitacion=%s
                ORDER BY (fecha_inicio IS NULL), fecha_inicio DESC, id_contrato DESC
                LIMIT 1
            """, [id_hab])
            row = ccur.fetchone()
            ccur.close()
            if not row:
                continue

            idc, _, ffin_raw = row
            ffin = _to_date(ffin_raw)
            if ffin is None:
                continue

            if ffin < hoy:
                out.append({
                    "id_habitacion": int(id_hab),
                    "id_piso": int(id_piso) if id_piso is not None else None,
                    "numero": None,
                    "direccion": None,
                    "id_contrato": int(idc),
                    "fecha_fin": ffin.strftime("%Y-%m-%d"),
                    "ocupada_en_tabla": (estado_tabla == "ocupada")
                })

        out.sort(key=lambda x: x["fecha_fin"])
        return jsonify(out)
    except Exception as e:
        app.logger.exception("Error en /api/contratos/caducados: %s", e)
        return jsonify([])
    finally:
        cur.close()

# -----------------------------------------------------------------------------
# API: locks (en memoria con TTL)
# -----------------------------------------------------------------------------
locks = {}  # idh -> {id_habitacion, id_piso, user_id, user_name, until}

def _purge_locks():
    now = datetime.utcnow()
    expired = [hid for hid, l in locks.items() if datetime.fromisoformat(l["until"]) <= now]
    for hid in expired:
        locks.pop(hid, None)

@app.route("/api/locks")
@login_required
def api_locks():
    _purge_locks()
    id_piso = request.args.get("id_piso")
    vals = list(locks.values())
    if id_piso is not None:
        vals = [l for l in vals if str(l.get("id_piso")) == str(id_piso)]
    return jsonify(vals)

@app.route("/api/lock/habitacion", methods=["POST"])
@login_required
def api_lock_habitacion():
    data = request.get_json(force=True, silent=True) or {}
    idh = str(data.get("id_habitacion"))
    ttl_min = int(data.get("ttl_min") or 15)
    if not idh:
        return jsonify({"ok": False, "error": "missing_id"}), 400

    _purge_locks()
    if idh in locks:
        return jsonify({"ok": False, "error": "locked", "locked_by": locks[idh]}), 409

    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT id_piso FROM habitaciones WHERE id_habitacion=%s", [idh])
        r = cur.fetchone()
        id_piso = r[0] if r else None
    finally:
        cur.close()

    until = (datetime.utcnow() + timedelta(minutes=ttl_min)).isoformat()
    lock = {
        "id_habitacion": int(idh),
        "id_piso": int(id_piso) if id_piso is not None else None,
        "user_id": int(current_user.id),
        "user_name": current_user.nombre,
        "until": until
    }
    locks[idh] = lock
    return jsonify({"ok": True, "lock": lock})

@app.route("/api/lock/habitacion/<int:id_habitacion>", methods=["DELETE"])
@login_required
def api_unlock_habitacion(id_habitacion):
    _purge_locks()
    locks.pop(str(id_habitacion), None)
    return jsonify({"ok": True})

# -----------------------------------------------------------------------------
# (Opcional) API: mapa simple de ocupación
# -----------------------------------------------------------------------------
@app.route("/api/mapa")
@login_required
def api_mapa():
    cur = mysql.connection.cursor()
    try:
        cur.execute("SELECT id_piso FROM pisos ORDER BY id_piso")
        pisos = [r[0] for r in cur.fetchall()]
        out = []
        for pid in pisos:
            cur.execute("SELECT COUNT(*) FROM habitaciones WHERE id_piso=%s", [pid])
            tot = cur.fetchone()[0]
            cur.execute("""
                SELECT COUNT(*) FROM habitaciones h
                LEFT JOIN (
                  SELECT id_habitacion FROM contratos WHERE fecha_fin IS NULL OR fecha_fin >= CURDATE()
                  GROUP BY id_habitacion
                ) cx ON cx.id_habitacion = h.id_habitacion
                WHERE h.id_piso=%s AND (LOWER(COALESCE(h.estado,''))='ocupada' OR cx.id_habitacion IS NOT NULL)
            """, [pid])
            occ = cur.fetchone()[0]
            ratio = (occ / tot) if tot else 0
            estado = "libre"
            if ratio > 0.66: estado = "ocupado"
            elif ratio > 0.0: estado = "parcial"

            try:
                cur.execute("SELECT direccion FROM pisos WHERE id_piso=%s", [pid])
                d = cur.fetchone()
                direccion = d[0] if d else f"Piso {pid}"
            except Exception:
                direccion = f"Piso {pid}"

            out.append({"id_piso": pid, "direccion": direccion, "estado": estado})
        return jsonify(out)
    finally:
        cur.close()

# -----------------------------------------------------------------------------
# Main
# -----------------------------------------------------------------------------
if __name__ == "__main__":
    # Evita bug del reloader en Windows (WERKZEUG_SERVER_FD)
    app.run(host="0.0.0.0", port=5000, debug=True, use_reloader=False)
