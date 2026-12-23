# Finca Santa Cruz · Envíos a México

La tienda usa la tarifa a domicilio más económica disponible en MXN para el destino y la cantidad. La recogida en La Paz y el reparto local de Puebla conservan sus condiciones. El menú de bebidas no se envía por paquetería.

## Configurar

- Usar la app de [Skydropx Pro](https://pro.skydropx.com/es-MX/merchant_stores/applications) correspondiente al entorno. Guardar SKYDROPX_CLIENT_ID y SKYDROPX_CLIENT_SECRET como secretos de Functions en Netlify. Nunca incluirlos en dist, HTML o el repositorio.
- SKYDROPX_MODE debe coincidir con COFFEE_NATURAL_PAYMENT_MODE (production o sandbox). SKYDROPX_SENDER_PHONE son los 10 dígitos del negocio. SKYDROPX_MAX_BOXES acepta 1 o 2. Si falta configuración, la web conserva solo las modalidades anteriores.
- Confirmar COFFEE_NATURAL_WEIGHT=200 g y COFFEE_NATURAL_PRICE=200 en la versión que se publique. Sincronizar con el paquete y la página de compra.
- Origen en La Paz, Puebla, CP 72160. Caja individual 11 × 8 × 21 cm, unos 300 g empacada. Caja doble según plantilla 30 × 22 × 16 cm, 1 kg. Para tres o cuatro se solicitan dos paquetes en una tarifa multipackage. Se cotiza al menos 1 kg por paquete según el [esquema de Skydropx](https://api-pro.skydropx.com/es-MX/api-docs.json). Verificar peso y medidas exteriores al empacar. Código de producto 50201700 y caja de cartón 4G.
- El cliente escribe su CP y selecciona la colonia si hay varias. La función coffee-postal usa el catálogo local de mx-codigos-postales. Si no encuentra el CP, permite completar la ubicación manualmente. La tarifa se guarda del lado servidor por 15 minutos para iniciar el pago. Se reserva para un solo pedido y se cobra en Mercado Pago junto a las bolsas. La cobertura depende de la paquetería.

## Cobertura de PuntoPost

- La oferta de PuntoPost se muestra por separado cuando Skydropx devuelve una tarifa válida y establecimientos de origen y destino para ese envío. Se guarda el primer punto de origen devuelto para el equipo en Puebla. El comprador elige el comercio de destino y proporciona correo para el QR.
- Sin puntos disponibles se conserva la opción a domicilio si existe. Si falla la consulta se permite reintentar. Si no hay tarifa válida, se bloquea el pago del envío nacional.
- Cambiar el CP, colonia o cantidad invalida la selección. Al pagar, el servidor comprueba el punto contra la cotización guardada.
- Antes de activar, verificar con la cuenta real de Skydropx que office_points devuelva ambas direcciones, que el punto de origen sea operativo y que el destinatario reciba el QR en un envío autorizado. Las pruebas locales usan datos simulados.

## Operación

1. En /nuestro-cafe/pedidos/ revisar el pedido pagado y su destino. Para PuntoPost, comprobar ambos establecimientos y llevar el paquete al punto de origen indicado tras imprimir la guía. Si un pedido queda en revisión, verificar el pago antes de despachar.
2. Revisar empaque, saldo y costo. Comprar la guía en la bandeja con confirmación dentro de 23 horas de la cotización. Ante un error, revisar primero Mis envíos en Skydropx. Una tarifa vencida requiere cotizar manualmente y registrar la guía ya comprada. No duplicar la compra.
3. Consultar la guía, imprimirla y entregar el paquete al transportista. La compra de guía no programa recolección. Marcar despachado y después entregado cuando corresponda. El cliente ve el rastreo al consultar la página de su pedido. No se envían mensajes automáticamente.

## Pruebas sin cobros

Ejecutar node --test scripts/coffee-shipping.test.mjs scripts/coffee-natural-checkout.test.cjs. Después de npm run build ejecutar node scripts/verify-coffee-bag.mjs con Chromium y WebKit. Estas pruebas simulan Skydropx y Mercado Pago. Verificar por separado las credenciales, cotización real, impresión de la primera guía y recepción del paquete.
