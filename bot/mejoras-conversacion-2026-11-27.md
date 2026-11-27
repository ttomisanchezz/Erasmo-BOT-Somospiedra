# Mejoras conversacionales de Erasmo (revisión del 27/11/2026)

Base: registro de aprendizaje del 18/11 (salida en vivo) al 27/11 13:40. 732 chats con respuesta de Erasmo,
4.495 mensajes de Sonnet, 211 "Enseguida te respondemos.", 287 reactivaciones, 8.025 mensajes de personas.
Leídos completos: todos los chats del 24 al 27/11 con 3 o más mensajes del cliente; del resto, búsquedas y conteos.

## A. Lo que pidió Tomás
1. **"Preguntá por Erasmo"** (21/11, 16:17): el cliente que va al local tiene que preguntar por **Franco o Jesús**.
   Al otro día ese cliente fue y no había granza roja ("Tanto me insististe..."). Arreglo: regla en "Datos del local"
   ("si va al local, que pregunte por Franco o Jesús"; Erasmo nunca se nombra como alguien del local) + la guardia
   frena "por Erasmo" en un texto al cliente.

## B. Errores que pasan hoy (commit 9a7e7ff)
2. **"Enseguida te respondemos" después de la despedida** (3 casos): "Ok gracias por su atencion.", "Sisi no hay drmaa",
   "Dela muchas gracias". `esCierre` no conoce "su", "hay", "drama", "dela"... Arreglo: sumar palabras y, si la despedida
   ya salió, un mensaje corto sin "?" ni números cuenta como cierre.
3. **Sonnet que no contesta**: 33 "sonnet-no-pudo" (18 el 24/11 entre las 16 y las 0). Casi todos timeout: el límite es
   20 s por llamada y el timeout no se reintenta. Leads que quedaron sin respuesta horas o días. Arreglo: 45 s y un reintento.
4. **Granza roja sin stock y Erasmo la ofrecía**: desde el 24/11 las personas dicen "no nos quedó roja", pero nadie mandó
   `#sinstock roja`. Erasmo la siguió cotizando y un cliente fue al local a buscarla. Arreglo: usar `#sinstock` (proceso).
5. **Reactivación a un cliente en plena compra** (...6590: ya tenía alias, seña y precio negociado): no reactivar si en el
   chat salió un alias/CBU o el cliente dijo que transfirió.
6. **"Son 1 bolsas"** (17 veces) y 6 formatos distintos para 1 bolsa. Arreglo: la línea 📦 la arma `cotizar`, no Sonnet.

## C. Mejoras de charla (con datos)
7. **El catálogo en el primer mensaje baja las respuestas.** "Quiero más información" contestado con PDF: responde el 48%
   (111/228); sin PDF: 77% (37/48). Otros arranques: 69% con PDF y 82% sin PDF. 209 chats terminan con el PDF y silencio
   (el PDF llega último y tapa la pregunta; pesa 7 MB y 2 clientes no lo pudieron abrir). Es correlación, no un A/B.
   Propuesta: primer mensaje = saludo + una pregunta; el catálogo cuando pide ver opciones o ya se sabe qué arma, y la
   pregunta DESPUÉS del PDF. Opcional: una versión liviana del PDF.
8. **Precio de la granza por m² o por bolsa**: las personas lo dan al toque ("la bolsa te sale $22.000"); Erasmo a veces
   dice "te paso el precio" y no lo pasa ("Pero precio x metro cuadrado???", "No me habías dicho el precio"). Regla: si
   pregunta precio de granza (bolsa o m²), sale la línea de 1 bolsa en esa misma respuesta y después se piden los m².
9. **Tela antimaleza**: 54 mensajes de clientes la nombran y todos escalan. Las personas contestan "$6.000 el metro, 1,50 de
   ancho". Cargarla en el panel y que la cotice el código (falta definir la cuenta, ver preguntas).
10. **Lo que las personas contestan y Erasmo escala o dice "no te puedo asesorar"**:
    - Pegamento (26 menciones): lajas/adoquines → "pegamento para porcelanato"; granza → va suelta, si querés que no se
      mueva hay pegamento para piedras en pinturerías (Mitre). No lo vendemos.
    - Tránsito de autos (41 menciones): la granza aguanta el paso de vehículos (piedra granítica, no se parte).
    - Mezclar colores de granza: sí, a gusto.
    - "¿Ustedes colocan?": "No, solo vendemos la piedra" (sin escalar; los contactos de colocadores siguen escalando).
    - "Mandame la ubicación" / "no los encuentro": Belgrano 3090, antes de Collón Curá, mano izquierda (no escalar).
11. **Envíos**: escala lo que las personas resuelven en un minuto ("por ahora no llegamos, podés retirarlo en el local"):
    Cutral Có, El Chocón, Añelo, Luis Beltrán, Villa Regina, Mari Menuco. "Soy de oro" (Fernández Oro) no lo reconoce.
    Y hay diferencias de precio: Centenario $35.000 (persona) vs $45.000 (Erasmo); Cipolletti $40.000 vs $45.000;
    General Roca no está en la lista pero las personas sí llevan (con otro precio).
12. **Tarjeta**: Erasmo pasa "con tarjeta, en un pago, $250.000" y una persona, el mismo día, "por el momento solo efectivo o
    transferencia". Hay que definir una sola respuesta.
13. **La despedida de Fran sale de más** (49 veces): también a "Yo los contacto, me interesa mucho", "junto la plata y te
    aviso", "cobro en diciembre". Eso no es "cierra sin comprar": es "más adelante". Mejor: frase cálida +
    `agendar_seguimiento` cuando da una pista de fecha ("cuando cobre" → el 1º o el 10 del mes que viene).

## D. Fuera de Erasmo (para el equipo)
- El mensaje de la mañana "disculpame que ayer ya era medio tarde" salió 22 veces a gente que Erasmo ya había atendido
  a la noche: queda raro (el cliente ve dos voces).
- El anuncio de tela antimaleza llega a Córdoba, Entre Ríos, Bahía Blanca y Tigre: revisar la segmentación.
