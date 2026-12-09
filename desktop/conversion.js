// Plan de conversion pour la lecture (fonctions pures, testables sans Electron).
// Décide quoi copier et quoi ré-encoder (fonction pure, testable)
function planConversion(info, ext, type) {
  const flux = (info && info.streams) || [];
  const v = flux.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  const as = flux.filter((s) => s.codec_type === 'audio');
  const fr = as.find((s) => /^(fre|fra|fr)/i.test((s.tags && s.tags.language) || ''));
  const a = fr || as[0];
  const vOk = !!v && ((v.codec_name === 'h264' && /^(yuvj?420p)$/.test(v.pix_fmt || 'yuv420p') && !/High (10|4:)/i.test(v.profile || '')) || v.codec_name === 'vp9');
  const aOk = !!a && ['aac', 'mp3'].includes(a.codec_name);
  const natif = ['mp4', 'm4v', 'mov', 'mkv', 'mk3d', 'webm'].includes(ext)
    && (!v || ['h264', 'vp8', 'vp9', 'av1'].includes(v.codec_name))
    && (!a || ['aac', 'mp3', 'opus', 'vorbis', 'flac'].includes(a.codec_name));
  const duree = parseFloat(info && info.format && info.format.duration) || parseFloat(v && v.duration) || 0;
  return { v, a, vOk, aOk, natif, duree, hauteur: (v && v.height) || 0, sortie: type === 'audio' || !v ? 'm4a' : 'mp4' };
}
function argsConversion(plan, entree, sortie, progressif) {
  const args = ['-hide_banner', '-nostdin', '-y', '-i', entree];
  if (plan.sortie === 'mp4') {
    args.push('-map', '0:' + plan.v.index);
    if (plan.a) args.push('-map', '0:' + plan.a.index);
    if (plan.vOk) args.push('-c:v', 'copy');
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.1', '-vf', "scale=w='min(1920,iw)':h=-2", '-force_key_frames', 'expr:gte(t,n_forced*2)');
    if (plan.a) { if (plan.aOk) args.push('-c:a', 'copy'); else args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2'); } else args.push('-an');
    // progressif : fichier « fragmenté », lisible pendant qu'il s'écrit ; sinon fichier classique prêt pour la lecture
    if (progressif) args.push('-flush_packets', '1'); // écriture immédiate sur le disque : la lecture peut commencer
    args.push('-sn', '-dn', '-movflags', progressif ? 'frag_keyframe+empty_moov+default_base_moof' : '+faststart');
  } else {
    args.push('-vn', '-map', '0:' + plan.a.index, '-c:a', 'aac', '-b:a', '192k', '-sn', '-dn', '-movflags', '+faststart');
  }
  args.push('-progress', 'pipe:1', '-nostats', sortie);
  return args;
}

// Remise en forme du fichier fragmenté en fichier MP4 classique (copie sans ré-encodage : quelques secondes)
function argsFinalisation(entree, sortie) {
  return ['-hide_banner', '-nostdin', '-y', '-i', entree, '-map', '0', '-c', 'copy', '-movflags', '+faststart', sortie];
}

module.exports = { planConversion, argsConversion, argsFinalisation };
