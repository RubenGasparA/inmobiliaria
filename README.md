Sistema de Gestión Inmobiliaria
Sistema web para automatizar la gestión de alquileres de habitaciones.
Características

Búsqueda inteligente de propiedades por calle
Gestión de habitaciones (libre/ocupada)
Generación automática de contratos
Validación de documentos (DNI/NIE/Pasaporte)
Base de datos con 1200+ habitaciones

Tecnologías

Backend: Flask + PostgreSQL
Frontend: HTML5 + JavaScript vanilla
Base de datos: PostgreSQL con SQLAlchemy

Instalación
Backend
bashcd backend
pip install -r requirements.txt
python init_db.py
python app.py
Frontend
Abrir frontend/index.html en navegador con servidor local.
Estructura
inmobiliaria/
├── backend/          # API Flask
├── frontend/         # Interfaz web
├── docs/            # Documentación
└── scripts/         # Scripts utilidad
Uso

Buscar calle en dropdown
Seleccionar piso
Ver habitaciones disponibles
Crear contrato en < 1 minuto

Estado
🚧 En desarrollo activo