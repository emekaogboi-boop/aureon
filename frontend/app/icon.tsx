import {ImageResponse} from "next/og";
export const size={width:512,height:512};export const contentType="image/png";
export default function Icon(){return new ImageResponse(<div style={{display:"flex",width:"100%",height:"100%",background:"#002868",borderRadius:112,alignItems:"center",justifyContent:"center"}}><svg width="420" height="420" viewBox="0 0 36 36"><path d="M18 7.5L27.5 27.5H23.2L18 16.2L12.8 27.5H8.5L18 7.5Z" fill="white"/><path d="M14.2 22.5H21.8L20.3 25.5H15.7L14.2 22.5Z" fill="#BF0A30"/></svg></div>,size)}
