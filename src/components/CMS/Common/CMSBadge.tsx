import React from "react";

interface CMSBadgeProps {
  children: React.ReactNode;
  variant?: "status" | "neutral" | "brand";
  status?: string;
  className?: string;
}

const CMSBadge: React.FC<CMSBadgeProps> = ({
  children,
  variant = "neutral",
  status,
  className = "",
}) => {
  const getStatusColor = (status: string) => {
    switch (status?.toUpperCase()) {
      case "DONE":
        return "bg-green-50 text-green-700 border-green-200";
      case "IN PROGRESS":
        return "bg-blue-50 text-blue-700 border-blue-200";
      case "WAITING FOR PAYMENT":
        return "bg-orange-50 text-orange-700 border-orange-200";
      case "REVIEWED":
        return "bg-purple-50 text-purple-700 border-purple-200";
      case "REVISION":
        return "bg-rose-50 text-rose-500 border-rose-200";
      case "CANCELLED":
        return "bg-ink/5 text-ink/50 border-ink/10 line-through";
      default:
        return "bg-paper text-ink/70 border-ink/[0.07]";
    }
  };

  const baseStyles =
    "text-xs font-semibold px-2.5 py-0.5 rounded-[6px] border whitespace-nowrap inline-flex items-center justify-center";

  const variantStyles = {
    status: status
      ? getStatusColor(status)
      : "bg-paper text-ink/70 border-ink/[0.07]",
    neutral: "bg-paper text-ink/70 border-ink/[0.07]",
    brand: "bg-violet-50 text-violet-700 border-violet-100",
  };

  return (
    <span className={`${baseStyles} ${variantStyles[variant]} ${className}`}>
      {children}
    </span>
  );
};

export default CMSBadge;
