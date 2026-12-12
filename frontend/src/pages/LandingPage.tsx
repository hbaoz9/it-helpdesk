import { useState } from 'react';
import {
  ArrowRightOutlined,
  CloseOutlined,
  MenuOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { homePath } from '../app/workspaces';
import HeroScrollStory from '../features/landing/HeroScrollStory';
import LandingBrandLogo from '../features/landing/LandingBrandLogo';
import LandingSections from '../features/landing/LandingSections';
import { useAuth } from '../shared/auth/useAuth';
import './LandingPage.css';

export default function LandingPage() {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const destination = user ? homePath(user.roles) : '/login';
  const headerActionLabel = user ? 'Vào workspace' : 'Đăng nhập';
  const finalCtaLabel = user ? 'Vào workspace hệ thống' : 'Đăng nhập hệ thống';

  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <div className="sd-landing">
      <a href="#sd-main-content" className="sd-skip-link">
        Chuyển đến nội dung chính
      </a>

      <header className="sd-header">
        <div className="sd-header-inner">
          <Link
            className="sd-header-brand"
            to="/"
            onClick={closeMobileMenu}
            aria-label="SmartDesk - Intelligent IT Support"
          >
            <LandingBrandLogo />
          </Link>

          <nav className="sd-header-nav" aria-label="Điều hướng chính">
            <a href="#tong-quan">Tổng quan</a>
            <a href="#nang-luc">Năng lực</a>
            <a href="#quy-trinh">Quy trình</a>
            <a href="#giao-dien">Giao diện</a>
          </nav>

          <div className="sd-header-actions">
            <Link className="sd-header-login-btn" to={destination}>
              <span>{headerActionLabel}</span>
              <ArrowRightOutlined />
            </Link>

            <button
              type="button"
              className="sd-mobile-menu-toggle"
              aria-expanded={mobileMenuOpen}
              aria-controls="sd-mobile-drawer"
              aria-label={mobileMenuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? <CloseOutlined /> : <MenuOutlined />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="sd-mobile-drawer"
            className="sd-mobile-nav"
            aria-label="Điều hướng di động"
          >
            <a href="#tong-quan" onClick={closeMobileMenu}>
              Tổng quan
            </a>
            <a href="#nang-luc" onClick={closeMobileMenu}>
              Năng lực
            </a>
            <a href="#quy-trinh" onClick={closeMobileMenu}>
              Quy trình
            </a>
            <a href="#giao-dien" onClick={closeMobileMenu}>
              Giao diện sản phẩm
            </a>
            <Link
              to={destination}
              className="sd-mobile-login-link"
              onClick={closeMobileMenu}
            >
              <span>{finalCtaLabel}</span>
              <ArrowRightOutlined />
            </Link>
          </nav>
        )}
      </header>

      <main id="sd-main-content">
        <HeroScrollStory
          destination={destination}
          actionLabel={headerActionLabel}
        />
        <LandingSections
          destination={destination}
          ctaButtonLabel={finalCtaLabel}
        />
      </main>
    </div>
  );
}
