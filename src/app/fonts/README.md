# AlloSitio.woff2

Allo 1.2.5 (`AlloVariableFriendly.woff2` del paquete `allo-font`) reducida a lo que usa el sitio: latín básico, pesos de 400 a 900 y el eje óptico completo. Pesa 113 KB en vez de 385. Los demás caracteres salen de `allo-font`, que solo se descarga si aparece alguno.

Para regenerarla con `fonttools` y `brotli`:

```sh
pyftsubset AlloVariableFriendly.woff2 --output-file=latin.ttf \
  --unicodes=U+20-7E,U+A0-FF,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2022,U+2026,U+2190,U+2192
fonttools varLib.instancer latin.ttf wght=400:900 -o latin-400.ttf
fonttools ttLib.woff2 compress latin-400.ttf -o AlloSitio.woff2
```

Licencia: SIL Open Font License 1.1, en [OFL.txt](OFL.txt).
