# Firmamento

Visor del cielo para el celular: apunta, mira las estrellas en su posición real y toca una para ver su nombre. Todo se calcula en el navegador; no hay backend.

## Usarlo

```
pnpm install
pnpm build
pnpm preview
```

En otra terminal, abre el túnel:

```
pnpm tunnel
```

`cloudflared` muestra una dirección `https://….trycloudflare.com`; ábrela en el celular. El HTTPS es obligatorio para la ubicación, los sensores y la cámara. La dirección cambia cada vez y solo funciona mientras el PC esté encendido.

## Desplegar con Dokploy

El `Dockerfile` compila el sitio y lo sirve con nginx en el puerto 80. No necesita variables de entorno ni base de datos.

1. En tu proyecto, crea una **Application** y conecta este repositorio, rama `main`.
2. En **Build Type** elige **Dockerfile**, con ruta `Dockerfile` y contexto `.`.
3. En **Domains** agrega tu dominio, puerto del contenedor `80`, con HTTPS y certificado Let's Encrypt.
4. Pulsa **Deploy**.

El HTTPS es obligatorio: sin él, el celular bloquea la ubicación, los sensores y la cámara.

## Otros comandos

- `pnpm dev`: desarrollo
- `pnpm test`: pruebas de astronomía y sensores
- `pnpm data`: regenera `public/data/` y `public/figures/`

## Datos

- Estrellas: [HYG Database](https://github.com/astronexus/HYG-Database), CC BY-SA 4.0. El catálogo incluido es una versión filtrada, con algunos nombres traducidos.
- Siluetas: ilustraciones de Johan Meuris para [Stellarium](https://github.com/Stellarium/stellarium), [Free Art License](https://artlibre.org/licence/lal/en/). Se convirtieron a WebP en escala de grises y se comparten bajo la misma licencia.
- Constelaciones: [d3-celestial](https://github.com/ofrohn/d3-celestial), BSD 3-Clause.
