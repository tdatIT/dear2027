package speech

import "time"

// Bit rates in kbit/s for layer III: MPEG-1 first, then MPEG-2 and 2.5.
var bitRates = [2][15]int{
	{0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320},
	{0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160},
}

// duration adds up the length of every MP3 frame. It returns 0 when there is none.
func duration(b []byte) time.Duration {
	if len(b) > 10 && string(b[:3]) == "ID3" { // skip a leading tag
		size := int(b[6])<<21 | int(b[7])<<14 | int(b[8])<<7 | int(b[9])
		b = b[min(len(b), 10+size):]
	}
	var total time.Duration
	for i := 0; i+4 <= len(b); {
		version, layer := b[i+1]>>3&3, b[i+1]>>1&3 // version: 3 is MPEG-1, 2 is MPEG-2, 0 is MPEG-2.5
		rate, freq := int(b[i+2]>>4), int(b[i+2]>>2&3)
		if b[i] != 0xFF || b[i+1]&0xE0 != 0xE0 || version == 1 || layer != 1 || rate == 0 || rate == 15 || freq == 3 {
			i++
			continue
		}
		hz, samples, table := [3]int{44100, 48000, 32000}[freq], 1152, 0
		if version != 3 {
			hz, samples, table = hz/2, 576, 1
		}
		if version == 0 {
			hz /= 2
		}
		total += time.Duration(samples) * time.Second / time.Duration(hz)
		i += samples/8*bitRates[table][rate]*1000/hz + int(b[i+2]>>1&1)
	}
	return total
}
