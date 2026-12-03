# TaskZone Kanban

1. En MongoDB Atlas: crea un cluster gratuito, un usuario de base de datos y en *Network Access* permite tu IP (o 0.0.0.0/0 para probar).
2. `cp .env.example .env` y pon tu cadena de conexión y un `JWT_SECRET` largo.
3. `docker compose up --build`
4. Abre http://localhost:3000 — el primer usuario que se registre es el administrador.
