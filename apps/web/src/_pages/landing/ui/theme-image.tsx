import Image from "next/image";

interface ThemeImageProps {
  src: string;
  alt: string;
  width: number;
  height: number;
  className: string;
  priority?: boolean;
}

const ThemeImage = ({
  alt,
  className,
  height,
  src,
  width,
  priority,
}: ThemeImageProps) => {
  return (
    <>
      <Image
        src={`/images/${src}.png`}
        alt={alt}
        width={width}
        height={height}
        className={`${className} dark:hidden`}
        priority={priority}
      />
      <Image
        src={`/images/${src}-dark.png`}
        alt={alt}
        width={width}
        height={height}
        className={`${className} hidden dark:block`}
      />
    </>
  );
};

export default ThemeImage;
