// The images a message carries, each made from the user's own file on a canvas: decoded by the
// browser (createImageBitmap), drawn at MAX_SIDE pixels on its longer side at most, then encoded
// as PNG, or as JPEG when PNG takes more than an image's share of the message, its sides shrunk
// until it fits. The canvas is the image the composer shows: no address is ever made of an
// image (the page's policy loads none), and no image is ever drawn from a record of the server.
import { grouped, IMAGES_BASE64, MAX_IMAGES } from "/bounds.js";
import { make, set } from "/dom.js";

export { MAX_IMAGES };
/** The characters of base64 one image takes at most: MAX_IMAGES of them stay under the message's bound. */
export const IMAGE_BASE64 = Math.floor(IMAGES_BASE64 / MAX_IMAGES);
/** The longest side an image is drawn at: pi's own, past which it would resize the image again. */
export const MAX_SIDE = 2000;
/** The bytes of a file the page decodes at most. */
export const MAX_FILE = 50 * 1024 * 1024;
/** The encodings tried at an image's first size, then at each smaller one. */
const FIRST = [["image/png"], ["image/jpeg", 0.9], ["image/jpeg", 0.75]];
const SMALLER = [["image/jpeg", 0.75]];
/** The factor the sides shrink by from one size to the next, and the sizes tried at most. */
const SHRINK = 0.7;
export const SIZES = 10;
/** The bytes made into text at once: few enough for the arguments of one call. */
const SLICE = 0x8000;

/** Whether a file says it is an image. */
export const isImage = (file) => typeof file?.type === "string" && file.type.startsWith("image/");

/** The base64 of some bytes, as btoa writes it. */
function base64(bytes) {
	let binary = "";
	for (let at = 0; at < bytes.length; at += SLICE) binary += String.fromCharCode(...bytes.subarray(at, at + SLICE));
	return btoa(binary);
}

/** The canvas drawn anew at a size, on white for a JPEG, which keeps no transparency. */
function draw(canvas, bitmap, width, height, opaque) {
	set(canvas, "width", width);
	set(canvas, "height", height);
	const context = canvas.getContext("2d");
	if (opaque) { context.fillStyle = "white"; context.fillRect(0, 0, width, height); }
	context.drawImage(bitmap, 0, 0, width, height);
}

function encoded(canvas, type, quality) {
	return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Le navigateur n’a pas pu encoder l’image."))), type, quality));
}

/**
 * An image of the user's file, ready to be sent: the canvas it is drawn on, its type and its
 * data in base64, IMAGE_BASE64 characters at most. A file the browser cannot decode, one past
 * MAX_FILE bytes, and one that fits at none of the SIZES sizes are refused, saying why.
 */
export async function imageOf(file) {
	if (!(file.size <= MAX_FILE)) throw new Error(`Image refusée : elle dépasse ${grouped(MAX_FILE / 1024 / 1024)} Mo.`);
	let bitmap;
	try { bitmap = await createImageBitmap(file); } catch { throw new Error("Image refusée : le navigateur ne sait pas la lire."); }
	try {
		const canvas = make("canvas");
		let scale = Math.min(1, MAX_SIDE / bitmap.width, MAX_SIDE / bitmap.height);
		for (let size = 0; size < SIZES; size++, scale *= SHRINK) {
			const width = Math.max(1, Math.round(bitmap.width * scale));
			const height = Math.max(1, Math.round(bitmap.height * scale));
			for (const [type, quality] of size === 0 ? FIRST : SMALLER) {
				draw(canvas, bitmap, width, height, type === "image/jpeg");
				const blob = await encoded(canvas, type, quality);
				// Base64 writes four characters for each three bytes, the last ones padded.
				if (4 * Math.ceil(blob.size / 3) > IMAGE_BASE64) continue;
				return { canvas, mimeType: blob.type, data: base64(new Uint8Array(await blob.arrayBuffer())), width, height };
			}
		}
		throw new Error("Image refusée : même réduite, elle reste trop lourde pour un message.");
	} finally { bitmap.close?.(); }
}
